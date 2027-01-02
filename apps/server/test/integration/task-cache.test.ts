import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import {
  createProjectSchema,
  createTaskSchema,
  type TaskDto,
  taskListQuerySchema,
} from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActivityRepository } from '../../src/modules/activities/activity.repository.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import {
  TaskCacheService,
  taskCacheVersionKey,
  taskDetailCacheKey,
} from '../../src/modules/cache/task-cache.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import { TaskAttachmentRepository } from '../../src/modules/tasks/task-attachment.repository.js'
import { createOrganizationServiceStub } from '../helpers/organization-stub.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
import { storageStub } from '../helpers/storage-stub.js'
import {
  clearRedisPrefix,
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  loadTestRedisUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('taskcache')
const { db, pool } = createDatabase(databaseUrl)
const redis = new Redis(loadTestRedisUrl(13))
const cache = new CacheService(
  { enabled: true, getClient: () => redis } as unknown as RedisService,
  new SingleflightService(),
)
const taskCache = new TaskCacheService(cache)
const activityRepository = new ActivityRepository(db)
const idempotencyService = new IdempotencyService(
  new IdempotencyRepository(db),
  new DatabaseTransactionService(db),
)
const projectService = new ProjectService(
  new ProjectRepository(db),
  new ProjectMemberRepository(db),
  activityRepository,
  new CacheHelperService(taskCache, createDashboardCacheStub()),
  new DatabaseTransactionService(db),
  idempotencyService,
  storageStub,
  createOrganizationServiceStub(),
  createOwnershipNotifier(db),
)
const outbox = {
  stage: async () => 'outbox-id',
  publish: async () => undefined,
} as unknown as NotificationOutboxService
const taskService = new TaskService(
  new TaskRepository(db),
  projectService,
  activityRepository,
  taskCache,
  createDashboardCacheStub(),
  new DatabaseTransactionService(db),
  idempotencyService,
  outbox,
  new TaskAttachmentRepository(db),
  storageStub,
)

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
  await redis.ping()
  await clearRedisPrefix(redis, 'taskflow:')
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
  await clearRedisPrefix(redis, 'taskflow:')
})

afterAll(async () => {
  await clearRedisPrefix(redis, 'taskflow:')
  await closeRedisClient(redis)
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('任务缓存写路径一致性集成', () => {
  it('list 与 detail 命中缓存，写路径更新后立即失效', async () => {
    const task = await taskService.create('u1', createTaskSchema.parse({ title: '原始标题' }))

    const first = await taskService.get('u1', task.id)
    expect(first.title).toBe('原始标题')

    await db.update(schema.task).set({ title: '直改标题' }).where(eq(schema.task.id, task.id))
    const cached = await taskService.get('u1', task.id)
    expect(cached.title).toBe('原始标题')

    const listBefore = await taskService.list('u1', taskListQuerySchema.parse({}))
    expect(listBefore.total).toBe(1)
    await db.insert(schema.task).values({
      id: 't-extra',
      userId: 'u1',
      title: '直插任务',
    })
    const stillCachedList = await taskService.list('u1', taskListQuerySchema.parse({}))
    expect(stillCachedList.total).toBe(1)

    await taskService.update('u1', task.id, { priority: 'high' })
    const fresh = await taskService.get('u1', task.id)
    expect(fresh.title).toBe('直改标题')
    expect(fresh.priority).toBe('high')
    const listAfter = await taskService.list('u1', taskListQuerySchema.parse({}))
    expect(listAfter.total).toBe(2)
  })

  it('项目成员共享失效：任一成员更新后其他成员读到新数据', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '协作项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '初始标题', projectId: project.id }),
    )

    await expect(taskService.get('u2', task.id)).resolves.toMatchObject({ title: '初始标题' })
    const cachedList = await taskService.list('u2', taskListQuerySchema.parse({}))
    expect(cachedList.items.map((item) => item.title)).toEqual(['初始标题'])

    await taskService.update('u1', task.id, { title: '成员更新标题' })

    await expect(taskService.get('u2', task.id)).resolves.toMatchObject({ title: '成员更新标题' })
    const freshList = await taskService.list('u2', taskListQuerySchema.parse({}))
    expect(freshList.items.map((item) => item.title)).toEqual(['成员更新标题'])
  })

  it('移除成员 / 删除项目后被影响用户缓存立即失效', async () => {
    const project = await projectService.create('u1', createProjectSchema.parse({ name: '项目一' }))
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '项目任务', projectId: project.id, assigneeId: 'u2' }),
    )

    const u2Cached = await taskService.get('u2', task.id)
    expect(u2Cached.title).toBe('项目任务')
    const u2CachedList = await taskService.list('u2', taskListQuerySchema.parse({}))
    expect(u2CachedList.items.map((item) => item.id)).toEqual([task.id])

    await projectService.removeMember('u1', project.id, 'u2')

    await expect(taskService.get('u2', task.id)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    })
    const u2List = await taskService.list('u2', taskListQuerySchema.parse({}))
    expect(u2List.items.map((item) => item.id)).not.toContain(task.id)
    const u1View = await taskService.get('u1', task.id)
    expect(u1View.assigneeId).toBeNull()

    await taskService.get('u1', task.id)
    await projectService.remove('u1', project.id)
    await expect(taskService.get('u1', task.id)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    })
    const u1List = await taskService.list('u1', taskListQuerySchema.parse({}))
    expect(u1List.total).toBe(0)
  })

  it('任务跨项目迁移时两边项目成员缓存均失效', async () => {
    const p1 = await projectService.create('u1', createProjectSchema.parse({ name: '项目一' }))
    await projectService.addMember('u1', p1.id, { email: 'u2@example.com' })
    const p2 = await projectService.create('u1', createProjectSchema.parse({ name: '项目二' }))
    await projectService.addMember('u1', p2.id, { email: 'u3@example.com' })
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '迁移任务', projectId: p1.id }),
    )

    await expect(taskService.get('u2', task.id)).resolves.toMatchObject({ projectId: p1.id })
    const u3Empty = await taskService.list('u3', taskListQuerySchema.parse({}))
    expect(u3Empty.items).toHaveLength(0)

    await taskService.update('u1', task.id, { projectId: p2.id })

    await expect(taskService.get('u2', task.id)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    })
    const u3List = await taskService.list('u3', taskListQuerySchema.parse({}))
    expect(u3List.items.map((item) => item.id)).toEqual([task.id])
  })

  it('不存在或不可见任务写入短 TTL 负缓存，版本变化后立即失效', async () => {
    const project = await projectService.create('u1', createProjectSchema.parse({ name: '项目一' }))
    const task = await taskService.create(
      'u1',
      createTaskSchema.parse({ title: '私有项目任务', projectId: project.id }),
    )

    await expect(taskService.get('u3', task.id)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    })
    const negativeKey = taskDetailCacheKey('u3', 0, task.id)
    await expect(redis.get(negativeKey)).resolves.toBe('null')
    const pttl = await redis.pttl(negativeKey)
    expect(pttl).toBeGreaterThan(0)
    expect(pttl).toBeLessThanOrEqual(6000)

    await projectService.addMember('u1', project.id, { email: 'u3@example.com' })
    await expect(redis.get(taskCacheVersionKey('u3'))).resolves.toBe('1')
    await expect(taskService.get('u3', task.id)).resolves.toMatchObject({
      id: task.id,
      title: '私有项目任务',
    })

    for (let i = 0; i < 2; i += 1) {
      await expect(taskService.get('u1', 'missing-id')).rejects.toMatchObject({
        status: HttpStatus.NOT_FOUND,
      })
    }
    const u1Version = await taskCache.getUserVersion('u1')
    await expect(redis.get(taskDetailCacheKey('u1', u1Version, 'missing-id'))).resolves.toBe('null')
  })

  it('并发慢读回填不覆盖新版本缓存', async () => {
    const staleDto: TaskDto = {
      id: 't1',
      userId: 'u1',
      projectId: null,
      assigneeId: null,
      title: '旧数据',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
      completedAt: null,
    }
    const freshDto: TaskDto = { ...staleDto, title: '新数据' }
    let releaseLoader!: (value: TaskDto) => void
    let signalStarted!: () => void
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve
    })
    const slowLoader = vi.fn(
      () =>
        new Promise<TaskDto>((resolve) => {
          releaseLoader = resolve
          signalStarted()
        }),
    )

    const slowRead = taskCache.readDetail('u1', 't1', slowLoader)
    await started
    await taskCache.invalidateUsers(['u1'])
    releaseLoader(staleDto)
    await expect(slowRead).resolves.toEqual(staleDto)

    const freshLoader = vi.fn().mockResolvedValue(freshDto)
    await expect(taskCache.readDetail('u1', 't1', freshLoader)).resolves.toEqual(freshDto)
    expect(freshLoader).toHaveBeenCalledOnce()

    const staleRaw = await redis.get(taskDetailCacheKey('u1', 0, 't1'))
    expect(staleRaw).toContain(staleDto.title)
  })

  it('缓存禁用时读写路径仍完整工作', async () => {
    const disabledTaskCache = new TaskCacheService(
      new CacheService(
        { enabled: false, getClient: () => null } as unknown as RedisService,
        new SingleflightService(),
      ),
    )
    const disabledProjectService = new ProjectService(
      new ProjectRepository(db),
      new ProjectMemberRepository(db),
      activityRepository,
      new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
      new DatabaseTransactionService(db),
      idempotencyService,
      storageStub,
      createOrganizationServiceStub(),
      createOwnershipNotifier(db),
    )
    const disabledTaskService = new TaskService(
      new TaskRepository(db),
      disabledProjectService,
      activityRepository,
      disabledTaskCache,
      createDashboardCacheStub(),
      new DatabaseTransactionService(db),
      idempotencyService,
      outbox,
      new TaskAttachmentRepository(db),
      storageStub,
    )

    const task = await disabledTaskService.create(
      'u1',
      createTaskSchema.parse({ title: '降级任务' }),
    )
    await expect(disabledTaskService.get('u1', task.id)).resolves.toMatchObject({ id: task.id })
    const list = await disabledTaskService.list('u1', taskListQuerySchema.parse({}))
    expect(list.total).toBe(1)
    await expect(
      disabledTaskService.update('u1', task.id, { priority: 'high' }),
    ).resolves.toMatchObject({ priority: 'high' })
    await expect(disabledTaskService.remove('u1', task.id)).resolves.toBeUndefined()
    await expect(disabledTaskService.get('u1', task.id)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    })
  })
})

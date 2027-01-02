import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import {
  activityListQuerySchema,
  createCommentSchema,
  createProjectSchema,
  createTaskSchema,
  ErrorCode,
  MessageKey,
  taskListQuerySchema,
} from '@repo/shared'
import { and, eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { translate } from '../../src/common/i18n/translate.js'
import { ActivityRepository } from '../../src/modules/activities/activity.repository.js'
import { CacheService } from '../../src/modules/cache/cache.service.js'
import { CacheHelperService } from '../../src/modules/cache/cache-helper.service.js'
import { SingleflightService } from '../../src/modules/cache/singleflight.service.js'
import { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { CommentRepository } from '../../src/modules/comments/comment.repository.js'
import { CommentService } from '../../src/modules/comments/comment.service.js'
import { DatabaseTransactionService } from '../../src/modules/database/database-transaction.service.js'
import { IdempotencyRepository } from '../../src/modules/idempotency/idempotency.repository.js'
import { IdempotencyService } from '../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import { TaskAttachmentRepository } from '../../src/modules/tasks/task-attachment.repository.js'
import { createOrganizationServiceStub } from '../helpers/organization-stub.js'
import { createOwnershipNotifier } from '../helpers/ownership-notifier-stub.js'
import { storageStub } from '../helpers/storage-stub.js'
import {
  createDashboardCacheStub,
  dropTasksTestDatabase,
  loadTasksTestDatabaseUrl,
  recreateTasksTestDatabase,
} from './helpers.js'

const databaseUrl = loadTasksTestDatabaseUrl()
const { db, pool } = createDatabase(databaseUrl)
const activityRepository = new ActivityRepository(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const idempotencyService = new IdempotencyService(
  new IdempotencyRepository(db),
  new DatabaseTransactionService(db),
)
const projectService = new ProjectService(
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
const outbox = {
  stage: async () => 'outbox-id',
  publish: async () => undefined,
} as unknown as NotificationOutboxService
const service = new TaskService(
  new TaskRepository(db),
  projectService,
  activityRepository,
  disabledTaskCache,
  createDashboardCacheStub(),
  new DatabaseTransactionService(db),
  idempotencyService,
  outbox,
  new TaskAttachmentRepository(db),
  storageStub,
)
const commentService = new CommentService(
  service,
  new CommentRepository(db),
  activityRepository,
  new DatabaseTransactionService(db),
  outbox,
  storageStub,
)

beforeAll(async () => {
  await recreateTasksTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "idempotency_key", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropTasksTestDatabase(databaseUrl)
})

describe('TaskService 集成', () => {
  it('按认证用户写入任务并把偏移时间归一化为 UTC 字符串', async () => {
    const input = createTaskSchema.parse({
      title: '  写 P2 计划  ',
      description: undefined,
      status: 'todo',
      priority: 'high',
      dueAt: '2026-12-19T20:00:00+08:00',
    })
    const dto = await service.create('u1', input)

    expect(dto).toMatchObject({
      userId: 'u1',
      title: '写 P2 计划',
      description: null,
      status: 'todo',
      priority: 'high',
      dueAt: '2026-12-19T12:00:00.000Z',
    })
    expect(dto.id).toMatch(/^[0-9a-f-]{36}$/)

    const rows = await db.select().from(schema.task)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.userId).toBe('u1')
  })

  it('description 传 null 或省略均落库为 null，归属由传入的 userId 决定', async () => {
    const withNull = await service.create('u1', {
      title: '任务 A',
      description: null,
      status: 'todo',
      priority: 'medium',
    })
    const omitted = await service.create('u2', {
      title: '任务 B',
      status: 'todo',
      priority: 'medium',
    })

    expect(withNull).toMatchObject({ userId: 'u1', description: null, dueAt: null })
    expect(omitted).toMatchObject({ userId: 'u2', description: null, dueAt: null })

    const rows = await db.select().from(schema.task)
    expect(rows.map((row) => row.userId).sort()).toEqual(['u1', 'u2'])
  })

  it('描述超过 10 张图片时创建与更新都被拒绝，10 张允许', async () => {
    const ten = Array.from(
      { length: 10 },
      (_, index) => `![i${index}](http://media.test/task-images/u1/${index}.png)`,
    ).join('\n')
    const eleven = `${ten}\n![extra](http://media.test/task-images/u1/extra.png)`

    await expect(
      service.create('u1', {
        title: '图片超限',
        description: eleven,
        status: 'todo',
        priority: 'medium',
      }),
    ).rejects.toMatchObject({
      code: 'TOO_MANY_TASK_IMAGES',
      messageKey: 'task.error.too_many_images',
    })

    const created = await service.create('u1', {
      title: '图片上限',
      description: ten,
      status: 'todo',
      priority: 'medium',
    })
    await expect(service.update('u1', created.id, { description: eleven })).rejects.toMatchObject({
      code: 'TOO_MANY_TASK_IMAGES',
      messageKey: 'task.error.too_many_images',
    })
  })
})

async function seedListTasks(): Promise<void> {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 19, 10, minutes))
  await db.insert(schema.task).values([
    {
      id: 't1',
      userId: 'u1',
      title: '任务一',
      status: 'todo',
      priority: 'low',
      dueAt: null,
      createdAt: at(0),
      updatedAt: at(0),
    },
    {
      id: 't2',
      userId: 'u1',
      title: '100% done',
      status: 'in_progress',
      priority: 'high',
      dueAt: new Date('2026-12-21T00:00:00.000Z'),
      createdAt: at(1),
      updatedAt: at(1),
    },
    {
      id: 't3',
      userId: 'u1',
      title: '任务三',
      description: 'Search Term inside',
      status: 'completed',
      priority: 'urgent',
      dueAt: new Date('2026-12-20T00:00:00.000Z'),
      createdAt: at(2),
      updatedAt: at(2),
    },
    {
      id: 't4',
      userId: 'u2',
      title: '他人的任务',
      status: 'todo',
      priority: 'medium',
      createdAt: at(3),
      updatedAt: at(3),
    },
  ])
}

describe('TaskService.list 集成', () => {
  beforeEach(async () => {
    await seedListTasks()
  })

  it('默认按 createdAt desc 返回当前用户任务并支持分页', async () => {
    const firstPage = await service.list('u1', taskListQuerySchema.parse({}))
    expect(firstPage.items.map((item) => item.id)).toEqual(['t3', 't2', 't1'])
    expect(firstPage.total).toBe(3)
    expect(firstPage.page).toBe(1)
    expect(firstPage.pageSize).toBe(20)

    const secondPage = await service.list(
      'u1',
      taskListQuerySchema.parse({ page: '2', pageSize: '2' }),
    )
    expect(secondPage.items.map((item) => item.id)).toEqual(['t1'])
    expect(secondPage.total).toBe(3)
    expect(secondPage.page).toBe(2)
    expect(secondPage.pageSize).toBe(2)
  })

  it('按 status 与 priority 筛选并同步 total', async () => {
    const byStatus = await service.list('u1', taskListQuerySchema.parse({ status: 'in_progress' }))
    expect(byStatus.items.map((item) => item.id)).toEqual(['t2'])
    expect(byStatus.total).toBe(1)

    const byPriority = await service.list('u1', taskListQuerySchema.parse({ priority: 'urgent' }))
    expect(byPriority.items.map((item) => item.id)).toEqual(['t3'])
    expect(byPriority.total).toBe(1)
  })

  it('关键词大小写不敏感匹配描述，且 % 与 _ 按字面量匹配', async () => {
    const byDescription = await service.list('u1', taskListQuerySchema.parse({ q: 'search term' }))
    expect(byDescription.items.map((item) => item.id)).toEqual(['t3'])

    const byPercent = await service.list('u1', taskListQuerySchema.parse({ q: '100%' }))
    expect(byPercent.items.map((item) => item.id)).toEqual(['t2'])

    const onlyPercent = await service.list('u1', taskListQuerySchema.parse({ q: '%' }))
    expect(onlyPercent.items.map((item) => item.id)).toEqual(['t2'])
  })

  it('按 dueAt desc 排序时 dueAt 为空的任务排在最后', async () => {
    const result = await service.list(
      'u1',
      taskListQuerySchema.parse({ sortBy: 'dueAt', sortOrder: 'desc' }),
    )
    expect(result.items.map((item) => item.id)).toEqual(['t2', 't3', 't1'])
  })

  it('createdAt 相同时按 id asc 稳定排序', async () => {
    const sameTime = new Date('2026-12-18T00:00:00.000Z')
    await db.insert(schema.task).values([
      {
        id: 't-b',
        userId: 'u1',
        title: 'B',
        createdAt: sameTime,
        updatedAt: sameTime,
      },
      {
        id: 't-a',
        userId: 'u1',
        title: 'A',
        createdAt: sameTime,
        updatedAt: sameTime,
      },
    ])

    const result = await service.list(
      'u1',
      taskListQuerySchema.parse({ sortBy: 'createdAt', sortOrder: 'asc' }),
    )
    expect(result.items.map((item) => item.id)).toEqual(['t-a', 't-b', 't1', 't2', 't3'])
  })

  it('查询其他用户只返回其自己的任务', async () => {
    const result = await service.list('u2', taskListQuerySchema.parse({}))
    expect(result.items.map((item) => item.id)).toEqual(['t4'])
    expect(result.total).toBe(1)
  })
})

describe('TaskService.get 集成', () => {
  beforeEach(async () => {
    await db.insert(schema.task).values({
      id: 't1',
      userId: 'u1',
      title: '详情任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      createdAt: new Date('2026-12-19T12:00:00.000Z'),
      updatedAt: new Date('2026-12-19T12:00:00.000Z'),
    })
  })

  it('返回自己的任务详情（字段齐全且可空字段为 null）', async () => {
    const dto = await service.get('u1', 't1')
    expect(dto).toEqual({
      id: 't1',
      userId: 'u1',
      title: '详情任务',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueAt: null,
      projectId: null,
      assigneeId: null,
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
      completedAt: null,
    })
  })

  it('跨用户访问与任务不存在均返回 404 TaskNotFound', async () => {
    for (const [userId, id] of [
      ['u2', 't1'],
      ['u1', 'missing-id'],
    ] as const) {
      await expect(service.get(userId, id)).rejects.toMatchObject({
        code: ErrorCode.NotFound,
        messageKey: MessageKey.TaskNotFound,
        status: 404,
      })
    }
  })

  it('全局过滤器按语言翻译任务不存在文案', () => {
    expect(translate(MessageKey.TaskNotFound, { lang: 'zh-CN' })).toBe('任务不存在')
    expect(translate(MessageKey.TaskNotFound, { lang: 'en-US' })).toBe('Task not found')
  })
})

describe('TaskService.update 集成', () => {
  const oldUpdatedAt = new Date('2026-01-01T00:00:00.000Z')

  beforeEach(async () => {
    await db.insert(schema.task).values({
      id: 't1',
      userId: 'u1',
      title: '旧标题',
      description: '原描述',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2026-02-01T00:00:00.000Z'),
      createdAt: oldUpdatedAt,
      updatedAt: oldUpdatedAt,
    })
  })

  it('仅更新传入字段并刷新 updatedAt', async () => {
    const dto = await service.update('u1', 't1', { title: '新标题' })

    expect(dto).toMatchObject({
      id: 't1',
      userId: 'u1',
      title: '新标题',
      description: '原描述',
      status: 'todo',
      priority: 'medium',
      dueAt: '2026-02-01T00:00:00.000Z',
    })
    expect(new Date(dto.updatedAt).getTime()).toBeGreaterThan(oldUpdatedAt.getTime())
  })

  it('显式 null 清空可空字段，偏移时间归一化为 UTC', async () => {
    const cleared = await service.update('u1', 't1', { description: null, dueAt: null })
    expect(cleared).toMatchObject({ description: null, dueAt: null })

    const withDueAt = await service.update('u1', 't1', {
      dueAt: '2026-12-19T20:00:00+08:00',
    })
    expect(withDueAt.dueAt).toBe('2026-12-19T12:00:00.000Z')
  })

  it('非本人更新返回 404 且原数据不变', async () => {
    await expect(service.update('u2', 't1', { title: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
    const row = await service.get('u1', 't1')
    expect(row.title).toBe('旧标题')
  })

  it('并发更新各自成功，最终归属不变且标题为其中一次写入', async () => {
    const results = await Promise.all([
      service.update('u1', 't1', { title: 'A' }),
      service.update('u1', 't1', { title: 'B' }),
    ])
    expect(results).toHaveLength(2)

    const rows = await db.select().from(schema.task)
    expect(rows).toHaveLength(1)
    expect(['A', 'B']).toContain(rows[0]?.title)
    expect(rows[0]?.userId).toBe('u1')
    expect(rows[0]?.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime())
  })

  it('重复提交相同字段值成功，不存在的任务返回 404', async () => {
    const first = await service.update('u1', 't1', { title: '旧标题' })
    expect(first.title).toBe('旧标题')

    await expect(service.update('u1', 'missing-id', { title: 'x' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
  })
})

describe('TaskService.update 状态流转集成', () => {
  beforeEach(async () => {
    await db.insert(schema.task).values({
      id: 't1',
      userId: 'u1',
      title: '流转任务',
      status: 'todo',
      priority: 'medium',
    })
  })

  it('todo → in_progress → completed 成功，completed → in_progress 可重新打开', async () => {
    const inProgress = await service.update('u1', 't1', { status: 'in_progress' })
    expect(inProgress.status).toBe('in_progress')

    const completed = await service.update('u1', 't1', { status: 'completed' })
    expect(completed.status).toBe('completed')

    const reopened = await service.update('u1', 't1', { status: 'in_progress' })
    expect(reopened.status).toBe('in_progress')
  })

  it('in_progress → todo 与 completed → todo 抛出 409 且数据库状态不变', async () => {
    await service.update('u1', 't1', { status: 'in_progress' })
    await expect(service.update('u1', 't1', { status: 'todo' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
      messageKey: MessageKey.InvalidTaskStatusTransition,
      params: { from: 'in_progress', to: 'todo' },
      status: 409,
    })
    const afterInProgress = await db.select().from(schema.task)
    expect(afterInProgress[0]?.status).toBe('in_progress')

    await service.update('u1', 't1', { status: 'completed' })
    await expect(service.update('u1', 't1', { status: 'todo' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
      messageKey: MessageKey.InvalidTaskStatusTransition,
      params: { from: 'completed', to: 'todo' },
      status: 409,
    })
    const afterCompleted = await db.select().from(schema.task)
    expect(afterCompleted[0]?.status).toBe('completed')
  })

  it('重复更新为相同状态成功', async () => {
    const sameTodo = await service.update('u1', 't1', { status: 'todo' })
    expect(sameTodo.status).toBe('todo')

    await service.update('u1', 't1', { status: 'completed' })
    const sameCompleted = await service.update('u1', 't1', { status: 'completed' })
    expect(sameCompleted.status).toBe('completed')
  })

  it('其他用户修改状态返回 404 且状态不变', async () => {
    await expect(service.update('u2', 't1', { status: 'in_progress' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
    const rows = await db.select().from(schema.task)
    expect(rows[0]?.status).toBe('todo')
  })

  it('按语言翻译非法状态流转文案并插值 from / to', () => {
    expect(
      translate(MessageKey.InvalidTaskStatusTransition, {
        lang: 'zh-CN',
        params: { from: 'completed', to: 'todo' },
      }),
    ).toBe('任务状态不能从 completed 变为 todo')
    expect(
      translate(MessageKey.InvalidTaskStatusTransition, {
        lang: 'en-US',
        params: { from: 'completed', to: 'todo' },
      }),
    ).toBe('Task status cannot transition from completed to todo')
  })
})

describe('TaskService.remove 集成', () => {
  beforeEach(async () => {
    await db.insert(schema.task).values([
      { id: 't1', userId: 'u1', title: '任务一' },
      { id: 't2', userId: 'u1', title: '任务二' },
    ])
  })

  it('删除自己的任务后记录消失，详情查询返回 404', async () => {
    await expect(service.remove('u1', 't1')).resolves.toBeUndefined()

    const rows = await db.select().from(schema.task)
    expect(rows.map((row) => row.id)).toEqual(['t2'])
    await expect(service.get('u1', 't1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
  })

  it('重复删除返回 404', async () => {
    await service.remove('u1', 't1')

    await expect(service.remove('u1', 't1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
  })

  it('删除其他用户的任务返回 404 且任务仍存在', async () => {
    await expect(service.remove('u2', 't2')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })

    const rows = await db.select().from(schema.task)
    expect(rows.map((row) => row.id).sort()).toEqual(['t1', 't2'])
  })
})

async function seedProjects(): Promise<void> {
  await db.insert(schema.project).values([
    { id: 'p1', ownerId: 'u1', name: '项目一' },
    { id: 'p2', ownerId: 'u3', name: 'u3 的项目' },
  ])
  await db.insert(schema.projectMember).values([
    { projectId: 'p1', userId: 'u1', role: 'owner' },
    { projectId: 'p1', userId: 'u2', role: 'member' },
    { projectId: 'p2', userId: 'u3', role: 'owner' },
  ])
}

async function seedProjectTasks(): Promise<void> {
  await db.insert(schema.task).values([
    { id: 't-p1-a', userId: 'u1', projectId: 'p1', title: '项目任务 A' },
    { id: 't-p1-b', userId: 'u2', projectId: 'p1', title: '项目任务 B' },
    { id: 't-personal', userId: 'u1', title: '个人任务' },
    { id: 't-p2', userId: 'u3', projectId: 'p2', title: '其他项目任务' },
  ])
}

describe('TaskService 项目权限集成', () => {
  beforeEach(async () => {
    await seedProjects()
    await seedProjectTasks()
  })

  it('项目成员可列出、查看、更新、删除项目任务；非成员不可见且访问返回 404', async () => {
    const u1List = await service.list('u1', taskListQuerySchema.parse({}))
    expect(u1List.items.map((item) => item.id).sort()).toEqual(['t-p1-a', 't-p1-b', 't-personal'])

    const u2List = await service.list('u2', taskListQuerySchema.parse({}))
    expect(u2List.items.map((item) => item.id).sort()).toEqual(['t-p1-a', 't-p1-b'])

    const u3List = await service.list('u3', taskListQuerySchema.parse({}))
    expect(u3List.items.map((item) => item.id)).toEqual(['t-p2'])

    await expect(service.get('u2', 't-p1-a')).resolves.toMatchObject({
      id: 't-p1-a',
      projectId: 'p1',
    })
    await expect(service.update('u2', 't-p1-a', { title: '成员改名' })).resolves.toMatchObject({
      id: 't-p1-a',
      title: '成员改名',
    })
    await expect(service.remove('u2', 't-p1-b')).resolves.toBeUndefined()

    for (const call of [
      () => service.get('u3', 't-p1-a'),
      () => service.update('u3', 't-p1-a', { title: 'hack' }),
      () => service.remove('u3', 't-p1-a'),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: ErrorCode.NotFound,
        messageKey: MessageKey.TaskNotFound,
        status: 404,
      })
    }
    const remaining = await db.select().from(schema.task).where(eq(schema.task.id, 't-p1-a'))
    expect(remaining[0]?.title).toBe('成员改名')
  })

  it('创建任务带合法 projectId 成功且写入 DTO；非成员创建返回项目 404 且不写库', async () => {
    const created = await service.create('u2', {
      title: '新项目任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })
    expect(created).toMatchObject({ userId: 'u2', projectId: 'p1', title: '新项目任务' })

    const before = await db.select().from(schema.task)
    await expect(
      service.create('u3', {
        title: '越权任务',
        status: 'todo',
        priority: 'medium',
        projectId: 'p1',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    const after = await db.select().from(schema.task)
    expect(after).toHaveLength(before.length)
  })

  it('list 带 projectId 只返回该项目任务；非成员按项目筛选返回项目 404', async () => {
    const result = await service.list('u1', taskListQuerySchema.parse({ projectId: 'p1' }))
    expect(result.items.map((item) => item.id).sort()).toEqual(['t-p1-a', 't-p1-b'])
    expect(result.total).toBe(2)

    await expect(
      service.list('u3', taskListQuerySchema.parse({ projectId: 'p1' })),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('update 可迁移任务项目归属，移出项目后原项目成员不再可见', async () => {
    const movedIn = await service.update('u1', 't-personal', { projectId: 'p1' })
    expect(movedIn.projectId).toBe('p1')

    const movedOut = await service.update('u2', 't-p1-b', { projectId: null })
    expect(movedOut).toMatchObject({ projectId: null, userId: 'u2' })

    await expect(service.get('u1', 't-p1-b')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.TaskNotFound,
      status: 404,
    })
    const u1List = await service.list('u1', taskListQuerySchema.parse({}))
    expect(u1List.items.map((item) => item.id).sort()).toEqual(['t-p1-a', 't-personal'])

    await expect(service.get('u2', 't-p1-b')).resolves.toMatchObject({
      id: 't-p1-b',
      projectId: null,
    })
  })

  it('非成员不能把个人任务移动到目标项目', async () => {
    await db.insert(schema.task).values({
      id: 't-u3-personal',
      userId: 'u3',
      title: 'u3 个人任务',
    })

    await expect(service.update('u3', 't-u3-personal', { projectId: 'p1' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    const rows = await db.select().from(schema.task).where(eq(schema.task.id, 't-u3-personal'))
    expect(rows[0]?.projectId).toBeNull()
  })

  it('删除项目级联删除其任务', async () => {
    await expect(projectService.remove('u1', 'p1')).resolves.toBeUndefined()

    const rows = await db.select().from(schema.task)
    expect(rows.map((row) => row.id).sort()).toEqual(['t-p2', 't-personal'])
  })
})

async function seedAssigneeProjects(): Promise<void> {
  await db.insert(schema.project).values([
    { id: 'p1', ownerId: 'u1', name: '项目一' },
    { id: 'p2', ownerId: 'u1', name: '项目二' },
  ])
  await db.insert(schema.projectMember).values([
    { projectId: 'p1', userId: 'u1', role: 'owner' },
    { projectId: 'p1', userId: 'u2', role: 'member' },
    { projectId: 'p2', userId: 'u1', role: 'owner' },
    { projectId: 'p2', userId: 'u3', role: 'member' },
  ])
}

describe('TaskService 任务分配集成', () => {
  beforeEach(async () => {
    await seedAssigneeProjects()
  })

  it('项目成员可被分配，非项目成员与个人任务分配返回 400', async () => {
    const created = await service.create('u1', {
      title: '分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u2',
    })
    expect(created).toMatchObject({ projectId: 'p1', assigneeId: 'u2' })

    await expect(
      service.create('u1', {
        title: '非成员',
        status: 'todo',
        priority: 'medium',
        projectId: 'p1',
        assigneeId: 'u3',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeNotMember,
      status: 400,
    })

    await expect(
      service.create('u1', {
        title: '个人任务',
        status: 'todo',
        priority: 'medium',
        assigneeId: 'u2',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeRequiresProject,
      status: 400,
    })

    const rows = await db.select().from(schema.task)
    expect(rows).toHaveLength(1)
  })

  it('取消分配、跨项目移动自动清空负责人、显式指定目标成员校验通过', async () => {
    const task = await service.create('u1', {
      title: '分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
      assigneeId: 'u2',
    })

    const unassigned = await service.update('u1', task.id, { assigneeId: null })
    expect(unassigned.assigneeId).toBeNull()

    await service.update('u1', task.id, { assigneeId: 'u2' })
    const moved = await service.update('u1', task.id, { projectId: 'p2' })
    expect(moved).toMatchObject({ projectId: 'p2', assigneeId: null })

    await service.update('u1', task.id, { projectId: 'p1', assigneeId: 'u2' })
    const movedWithAssignee = await service.update('u1', task.id, {
      projectId: 'p2',
      assigneeId: 'u3',
    })
    expect(movedWithAssignee).toMatchObject({ projectId: 'p2', assigneeId: 'u3' })

    await expect(
      service.update('u1', task.id, { projectId: 'p1', assigneeId: 'u3' }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeNotMember,
      status: 400,
    })
  })

  it('非成员尝试把任务移动到非成员项目返回 404 项目', async () => {
    const personal = await service.create('u2', {
      title: 'u2 个人任务',
      status: 'todo',
      priority: 'medium',
    })

    await expect(service.update('u2', personal.id, { projectId: 'p2' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('按语言翻译任务负责人错误文案', () => {
    expect(translate(MessageKey.TaskAssigneeRequiresProject, { lang: 'zh-CN' })).toBe(
      '只有项目任务可以设置负责人',
    )
    expect(translate(MessageKey.TaskAssigneeNotMember, { lang: 'zh-CN' })).toBe(
      '负责人必须是项目成员',
    )
    expect(translate(MessageKey.TaskAssigneeRequiresProject, { lang: 'en-US' })).toBe(
      'Only project tasks can have an assignee',
    )
    expect(translate(MessageKey.TaskAssigneeNotMember, { lang: 'en-US' })).toBe(
      'The assignee must be a member of the project',
    )
  })
})

describe('TaskService 活动记录集成', () => {
  it('任务创建、更新、删除写入活动，更新无实际变化不写活动', async () => {
    const created = await service.create('u1', {
      title: '活动任务',
      status: 'todo',
      priority: 'medium',
    })
    let rows = await db.select().from(schema.activity)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      projectId: null,
      taskId: created.id,
      actorId: 'u1',
      type: 'task_created',
      data: { taskId: created.id, title: '活动任务' },
    })

    await service.update('u1', created.id, { title: '活动任务' })
    expect(await db.select().from(schema.activity)).toHaveLength(1)

    await service.update('u1', created.id, { title: '新标题', status: 'in_progress' })
    rows = await db.select().from(schema.activity)
    expect(rows).toHaveLength(2)
    const updated = rows.find((row) => row.type === 'task_updated')
    expect(updated).toMatchObject({
      projectId: null,
      taskId: created.id,
      actorId: 'u1',
      data: {
        taskId: created.id,
        title: '新标题',
        changes: [
          { field: 'title', from: '活动任务', to: '新标题' },
          { field: 'status', from: 'todo', to: 'in_progress' },
        ],
      },
    })

    await service.remove('u1', created.id)
    rows = await db.select().from(schema.activity)
    const deleted = rows.find((row) => row.type === 'task_deleted')
    expect(deleted).toMatchObject({
      projectId: null,
      taskId: null,
      actorId: 'u1',
      data: { taskId: created.id, title: '新标题' },
    })
  })

  it('项目任务更新负责人写入 assigneeId 变更活动', async () => {
    await seedAssigneeProjects()
    const created = await service.create('u1', {
      title: '分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })

    await service.update('u1', created.id, { assigneeId: 'u2' })

    const rows = await db.select().from(schema.activity)
    const updated = rows.find((row) => row.type === 'task_updated')
    expect(updated).toMatchObject({
      projectId: 'p1',
      taskId: created.id,
      actorId: 'u1',
      data: {
        taskId: created.id,
        title: '分配任务',
        changes: [{ field: 'assigneeId', from: null, to: 'u2' }],
      },
    })
  })
})

describe('ProjectService 项目活动流集成', () => {
  beforeEach(async () => {
    await seedProjects()
    await seedProjectTasks()
  })

  it('删除项目任务后项目活动流保留 task_deleted 且保留原任务信息', async () => {
    const created = await service.create('u1', {
      title: '将被删除',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })
    await service.remove('u2', created.id)

    const result = await projectService.listActivities(
      'u1',
      'p1',
      activityListQuerySchema.parse({}),
    )
    const deleted = result.items.find((item) => item.type === 'task_deleted')
    expect(deleted).toMatchObject({
      projectId: 'p1',
      taskId: null,
      actorId: 'u2',
      actorName: 'User 2',
      data: { taskId: created.id, title: '将被删除' },
    })
    expect(deleted?.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('项目活动按 createdAt desc, id desc 游标分页', async () => {
    const base = (minutes: number) => new Date(Date.UTC(2026, 11, 19, 10, minutes))
    await db.insert(schema.activity).values([
      {
        id: 'a-c',
        projectId: 'p1',
        actorId: 'u1',
        type: 'task_deleted',
        data: { taskId: 'tc', title: 'C' },
        createdAt: base(1),
      },
      {
        id: 'a-b',
        projectId: 'p1',
        actorId: 'u1',
        type: 'task_deleted',
        data: { taskId: 'tb', title: 'B' },
        createdAt: base(2),
      },
      {
        id: 'a-a',
        projectId: 'p1',
        actorId: 'u1',
        type: 'task_deleted',
        data: { taskId: 'ta', title: 'A' },
        createdAt: base(2),
      },
    ])

    const firstPage = await projectService.listActivities(
      'u1',
      'p1',
      activityListQuerySchema.parse({ pageSize: '2' }),
    )
    expect(firstPage.items.map((item) => item.id)).toEqual(['a-b', 'a-a'])
    expect(firstPage.nextCursor).not.toBeNull()

    // 翻页间隙头部插入新活动：游标锚定在上一页末尾，下一页不应重复已读数据
    await db.insert(schema.activity).values({
      id: 'a-d',
      projectId: 'p1',
      actorId: 'u1',
      type: 'task_deleted',
      data: { taskId: 'td', title: 'D' },
      createdAt: base(3),
    })

    const secondPage = await projectService.listActivities(
      'u1',
      'p1',
      activityListQuerySchema.parse({
        pageSize: '2',
        cursor: firstPage.nextCursor ?? undefined,
      }),
    )
    expect(secondPage.items.map((item) => item.id)).toEqual(['a-c'])
    expect(secondPage.nextCursor).toBeNull()
  })
})

describe('任务评论与可见性集成', () => {
  beforeEach(async () => {
    await seedProjects()
    await seedProjectTasks()
  })

  it('个人任务活动与评论仅创建者可访问，评论内容 trim 后落库并生成活动', async () => {
    const personal = await service.create('u1', {
      title: '个人任务 2',
      status: 'todo',
      priority: 'medium',
    })
    const comment = await commentService.create(
      'u1',
      personal.id,
      createCommentSchema.parse({ content: '  你好  ' }),
    )
    expect(comment).toMatchObject({
      taskId: personal.id,
      authorId: 'u1',
      authorName: 'User 1',
      content: '你好',
    })
    expect(comment.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const comments = await commentService.list('u1', personal.id, { pageSize: 20 })
    expect(comments.items).toHaveLength(1)
    expect(comments.nextCursor).toBeNull()
    expect(comments.items[0]).toMatchObject({
      id: comment.id,
      authorId: 'u1',
      authorName: 'User 1',
      content: '你好',
    })

    const activities = await service.listActivities(
      'u1',
      personal.id,
      activityListQuerySchema.parse({}),
    )
    expect(activities.items).toHaveLength(2)
    expect(activities.items.map((item) => item.type).sort()).toEqual([
      'comment_created',
      'task_created',
    ])
    const commentActivity = activities.items.find((item) => item.type === 'comment_created')
    expect(commentActivity).toMatchObject({
      projectId: null,
      taskId: personal.id,
      actorId: 'u1',
      actorName: 'User 1',
      data: { taskId: personal.id, title: '个人任务 2', commentId: comment.id },
    })

    for (const call of [
      () => service.listActivities('u2', personal.id, activityListQuerySchema.parse({})),
      () => commentService.list('u2', personal.id, { pageSize: 20 }),
      () => commentService.create('u2', personal.id, { content: '越权' }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: ErrorCode.NotFound,
        messageKey: MessageKey.TaskNotFound,
        status: 404,
      })
    }
  })

  it('评论 DTO 返回当前用户头像地址', async () => {
    await db
      .update(schema.user)
      .set({ image: 'avatars/u1/avatar.webp' })
      .where(eq(schema.user.id, 'u1'))
    const personal = await service.create('u1', {
      title: '头像任务',
      status: 'todo',
      priority: 'medium',
    })

    const comment = await commentService.create('u1', personal.id, { content: '头像评论' })
    expect(comment.authorImageUrl).toBe('http://media.test/avatars/u1/avatar.webp')

    const comments = await commentService.list('u1', personal.id, { pageSize: 20 })
    expect(comments.items[0]?.authorImageUrl).toBe('http://media.test/avatars/u1/avatar.webp')
  })

  it('项目成员可发表与查询评论，评论生成 comment_created 活动且列表分页正确', async () => {
    const first = await commentService.create(
      'u2',
      't-p1-a',
      createCommentSchema.parse({ content: '  第一条评论  ' }),
    )
    expect(first).toMatchObject({
      taskId: 't-p1-a',
      authorId: 'u2',
      authorName: 'User 2',
      content: '第一条评论',
    })
    await commentService.create('u1', 't-p1-a', { content: '第二条' })
    await commentService.create('u2', 't-p1-a', { content: '第三条' })

    const all = await commentService.list('u2', 't-p1-a', { pageSize: 20 })
    expect(all.items).toHaveLength(3)
    expect(all.nextCursor).toBeNull()
    expect(all.items.map((item) => item.authorName).sort()).toEqual(['User 1', 'User 2', 'User 2'])
    expect(all.items.every((item) => /^\d{4}-\d{2}-\d{2}T/.test(item.createdAt))).toBe(true)

    const page1 = await commentService.list('u2', 't-p1-a', { pageSize: 2 })
    expect(page1.items).toHaveLength(2)
    expect(page1.nextCursor).not.toBeNull()
    if (!page1.nextCursor) throw new Error('评论首页缺少下一页游标')
    const page2 = await commentService.list('u2', 't-p1-a', {
      cursor: page1.nextCursor,
      pageSize: 2,
    })
    expect(page2.items).toHaveLength(1)
    expect(page2.nextCursor).toBeNull()
    expect(new Set([...page1.items, ...page2.items].map((item) => item.id)).size).toBe(3)

    // 新评论插入头部后，从头按游标逐页拉取仍不重复、不漏项
    await commentService.create('u1', 't-p1-a', { content: '第四条' })
    const afterInsertPage1 = await commentService.list('u2', 't-p1-a', { pageSize: 2 })
    expect(afterInsertPage1.nextCursor).not.toBeNull()
    if (!afterInsertPage1.nextCursor) throw new Error('新评论后首页缺少下一页游标')
    const afterInsertPage2 = await commentService.list('u2', 't-p1-a', {
      cursor: afterInsertPage1.nextCursor,
      pageSize: 2,
    })
    expect(
      new Set([...afterInsertPage1.items, ...afterInsertPage2.items].map((item) => item.id)).size,
    ).toBe(4)
    // 沿用旧游标继续翻页不会重复已加载的评论
    const nextPage = await commentService.list('u2', 't-p1-a', {
      cursor: page1.nextCursor,
      pageSize: 2,
    })
    expect(nextPage.items.map((item) => item.id)).not.toContain(page1.items[1]?.id)

    const activities = await service.listActivities(
      'u1',
      't-p1-a',
      activityListQuerySchema.parse({}),
    )
    const commentActivity = activities.items.find(
      (item) => item.type === 'comment_created' && item.data.commentId === first.id,
    )
    expect(commentActivity).toMatchObject({
      projectId: 'p1',
      taskId: 't-p1-a',
      actorId: 'u2',
      actorName: 'User 2',
      data: { taskId: 't-p1-a', title: '项目任务 A', commentId: first.id },
    })
  })

  it('非项目成员无法对项目任务评论、查看评论或查看活动，均返回 404', async () => {
    for (const call of [
      () => commentService.create('u3', 't-p1-a', { content: '越权' }),
      () => commentService.list('u3', 't-p1-a', { pageSize: 20 }),
      () => service.listActivities('u3', 't-p1-a', activityListQuerySchema.parse({})),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: ErrorCode.NotFound,
        messageKey: MessageKey.TaskNotFound,
        status: 404,
      })
    }
  })
})

describe('TaskService 事务回滚集成', () => {
  function failingActivity(): ActivityRepository {
    return {
      create: async () => {
        throw new Error('activity insert failed')
      },
      listByTask: activityRepository.listByTask,
    } as unknown as ActivityRepository
  }

  it('活动写入失败时事务回滚，任务与活动都不落库且不暂存、发布通知', async () => {
    let stageCalls = 0
    let publishCalls = 0
    const failingService = new TaskService(
      new TaskRepository(db),
      projectService,
      failingActivity(),
      disabledTaskCache,
      createDashboardCacheStub(),
      new DatabaseTransactionService(db),
      idempotencyService,
      {
        stage: async () => {
          stageCalls += 1
          return 'outbox-id'
        },
        publish: async () => {
          publishCalls += 1
        },
      } as unknown as NotificationOutboxService,
      new TaskAttachmentRepository(db),
      storageStub,
    )

    await expect(
      failingService.create('u1', { title: '回滚任务', status: 'todo', priority: 'medium' }),
    ).rejects.toThrow('activity insert failed')

    expect(await db.select().from(schema.task)).toHaveLength(0)
    expect(await db.select().from(schema.activity)).toHaveLength(0)
    expect(stageCalls).toBe(0)
    expect(publishCalls).toBe(0)
  })

  it('更新时活动写入失败事务回滚，任务标题保持原值且无 task_updated 活动', async () => {
    const task = await service.create('u1', {
      title: '原值标题',
      status: 'todo',
      priority: 'medium',
    })
    const failingService = new TaskService(
      new TaskRepository(db),
      projectService,
      failingActivity(),
      disabledTaskCache,
      createDashboardCacheStub(),
      new DatabaseTransactionService(db),
      idempotencyService,
      outbox,
      new TaskAttachmentRepository(db),
      storageStub,
    )

    await expect(
      failingService.update('u1', task.id, { title: '不应生效', status: 'in_progress' }),
    ).rejects.toThrow('activity insert failed')

    const rows = await db.select().from(schema.task)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.title).toBe('原值标题')
    expect(rows[0]?.status).toBe('todo')
    const activities = await db.select().from(schema.activity)
    expect(activities.filter((row) => row.type === 'task_updated')).toHaveLength(0)
  })
})

describe('TaskService 并发更新集成', () => {
  it('并发更新同一任务时后到请求基于最新状态校验，非法回退返回 409', async () => {
    const task = await service.create('u1', {
      title: '并发任务',
      status: 'todo',
      priority: 'medium',
    })

    let markUpdated!: () => void
    const updated = new Promise<void>((resolve) => {
      markUpdated = resolve
    })
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const firstRequest = db.transaction(async (tx) => {
      await tx.update(schema.task).set({ status: 'in_progress' }).where(eq(schema.task.id, task.id))
      markUpdated()
      await gate
    })

    await updated
    const secondRequest = expect(
      service.update('u1', task.id, { status: 'todo' }),
    ).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskStatusTransition,
      messageKey: MessageKey.InvalidTaskStatusTransition,
      status: HttpStatus.CONFLICT,
    })
    // 给第二个请求时间进入行锁等待
    await new Promise((resolve) => setTimeout(resolve, 100))
    release()
    await firstRequest
    await secondRequest

    const [row] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(row?.status).toBe('in_progress')
    const activities = await db
      .select()
      .from(schema.activity)
      .where(eq(schema.activity.taskId, task.id))
    expect(activities.filter((item) => item.type === 'task_updated')).toHaveLength(0)
  })

  it('并发部分更新各自只修改传入字段，不互相覆盖', async () => {
    const created = await service.create('u1', {
      title: '原标题',
      status: 'todo',
      priority: 'medium',
    })

    await Promise.all([
      service.update('u1', created.id, { title: '并发新标题' }),
      service.update('u1', created.id, { priority: 'urgent' }),
    ])

    await expect(service.get('u1', created.id)).resolves.toMatchObject({
      title: '并发新标题',
      priority: 'urgent',
    })
  })

  it('并发推进同一状态不破坏状态机且最终状态正确', async () => {
    const created = await service.create('u1', {
      title: '状态并发',
      status: 'todo',
      priority: 'medium',
    })

    const results = await Promise.allSettled([
      service.update('u1', created.id, { status: 'in_progress' }),
      service.update('u1', created.id, { status: 'in_progress' }),
    ])
    expect(results.filter((item) => item.status === 'fulfilled').length).toBeGreaterThanOrEqual(1)
    await expect(service.get('u1', created.id)).resolves.toMatchObject({ status: 'in_progress' })
  })

  it('并发移除成员与分配任务后不会留下非成员负责人', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '并发移除项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await service.create('u1', {
      title: '并发分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })

    await Promise.allSettled([
      projectService.removeMember('u1', project.id, 'u2'),
      service.update('u1', task.id, { assigneeId: 'u2' }),
    ])

    const [finalTask] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(finalTask?.assigneeId).toBeNull()
    const members = await db
      .select()
      .from(schema.projectMember)
      .where(
        and(eq(schema.projectMember.projectId, project.id), eq(schema.projectMember.userId, 'u2')),
      )
    expect(members).toHaveLength(0)
  })

  it('成员被移除后再分配该用户返回 400 且不更新任务', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '移除后分配项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await service.create('u1', {
      title: '移除后分配任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })
    await projectService.removeMember('u1', project.id, 'u2')

    await expect(service.update('u1', task.id, { assigneeId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.InvalidTaskAssignee,
      messageKey: MessageKey.TaskAssigneeNotMember,
      status: HttpStatus.BAD_REQUEST,
    })
    const [row] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(row?.assigneeId).toBeNull()
  })
})

describe('CommentService 事务回滚集成', () => {
  it('评论活动写入失败时评论与活动都不落库且不发送通知', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '评论回滚项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await service.create('u1', {
      title: '评论回滚任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })
    let stageCalls = 0
    let publishCalls = 0
    const failingCommentActivity = {
      create: async () => {
        throw new Error('activity insert failed')
      },
      listByTask: activityRepository.listByTask,
      listByProject: activityRepository.listByProject,
    } as unknown as ActivityRepository
    const failingCommentService = new CommentService(
      service,
      new CommentRepository(db),
      failingCommentActivity,
      new DatabaseTransactionService(db),
      {
        stage: async () => {
          stageCalls += 1
          return 'outbox-id'
        },
        publish: async () => {
          publishCalls += 1
        },
      } as unknown as NotificationOutboxService,
      storageStub,
    )

    await expect(
      failingCommentService.create('u2', task.id, { content: '回滚评论' }),
    ).rejects.toThrow('activity insert failed')

    expect(await db.select().from(schema.comment)).toHaveLength(0)
    expect(
      await db.select().from(schema.activity).where(eq(schema.activity.type, 'comment_created')),
    ).toHaveLength(0)
    expect(stageCalls).toBe(0)
    expect(publishCalls).toBe(0)
  })
})

describe('TaskService 创建幂等集成', () => {
  it('同 key 同请求返回同一任务且只落库一条任务与一条活动', async () => {
    const input = { title: '幂等任务', status: 'todo' as const, priority: 'medium' as const }
    const first = await service.create('u1', input, 'task-create-key-1')
    const second = await service.create('u1', input, 'task-create-key-1')

    expect(second.id).toBe(first.id)
    expect(await db.select().from(schema.task)).toHaveLength(1)
    expect(await db.select().from(schema.activity)).toHaveLength(1)
    expect(await db.select().from(schema.idempotencyKey)).toHaveLength(1)
  })

  it('同 key 不同标题创建返回 409 且不新增任务', async () => {
    await service.create(
      'u1',
      { title: '原标题', status: 'todo', priority: 'medium' },
      'task-create-key-2',
    )

    await expect(
      service.create(
        'u1',
        { title: '新标题', status: 'todo', priority: 'medium' },
        'task-create-key-2',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.IdempotencyKeyConflict,
      status: HttpStatus.CONFLICT,
    })
    expect(await db.select().from(schema.task)).toHaveLength(1)
  })
})

it('按 dueFrom / dueTo 闭区间过滤任务并排除无截止时间任务', async () => {
  await db.insert(schema.task).values([
    {
      userId: 'u1',
      title: '范围内',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2026-12-30T10:00:00.000Z'),
    },
    {
      userId: 'u1',
      title: '边界',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2027-01-04T00:00:00.000Z'),
    },
    {
      userId: 'u1',
      title: '范围外',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date('2027-01-05T00:00:00.000Z'),
    },
    { userId: 'u1', title: '无截止', status: 'todo', priority: 'medium', dueAt: null },
  ])
  const result = await service.list('u1', {
    page: 1,
    pageSize: 20,
    sortBy: 'dueAt',
    sortOrder: 'asc',
    dueFrom: '2026-12-28T00:00:00.000Z',
    dueTo: '2027-01-04T00:00:00.000Z',
  })
  expect(result.total).toBe(2)
  expect(result.items.map((item) => item.title)).toEqual(['范围内', '边界'])
})

it('dueScope 筛选与仪表盘已逾期 / 7 天内到端口径一致', async () => {
  const now = Date.now()
  const hour = 3_600_000
  const day = 24 * hour
  await db.insert(schema.task).values([
    {
      userId: 'u1',
      title: '已逾期',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date(now - day),
    },
    {
      userId: 'u1',
      title: '已逾期但已完成',
      status: 'completed',
      priority: 'medium',
      dueAt: new Date(now - day),
      completedAt: new Date(now - hour),
    },
    {
      userId: 'u1',
      title: '明天到期',
      status: 'in_progress',
      priority: 'medium',
      dueAt: new Date(now + day),
    },
    {
      userId: 'u1',
      title: '已完成且明天到期',
      status: 'completed',
      priority: 'medium',
      dueAt: new Date(now + day),
      completedAt: new Date(now - hour),
    },
    {
      userId: 'u1',
      title: '超出 7 天',
      status: 'todo',
      priority: 'medium',
      dueAt: new Date(now + 10 * day),
    },
    { userId: 'u1', title: '无截止', status: 'todo', priority: 'medium', dueAt: null },
  ])

  const overdue = await service.list('u1', {
    page: 1,
    pageSize: 20,
    sortBy: 'dueAt',
    sortOrder: 'asc',
    dueScope: 'overdue',
  })
  expect(overdue.total).toBe(1)
  expect(overdue.items.map((item) => item.title)).toEqual(['已逾期'])

  const dueSoon = await service.list('u1', {
    page: 1,
    pageSize: 20,
    sortBy: 'dueAt',
    sortOrder: 'asc',
    dueScope: 'due_soon',
    timezone: 'Asia/Shanghai',
  })
  expect(dueSoon.total).toBe(1)
  expect(dueSoon.items.map((item) => item.title)).toEqual(['明天到期'])
})

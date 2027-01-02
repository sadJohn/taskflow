import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import {
  activityListQuerySchema,
  addProjectMemberSchema,
  createProjectSchema,
  ErrorCode,
  MessageKey,
  projectListQuerySchema,
} from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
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
  dropProjectsTestDatabase,
  loadProjectsTestDatabaseUrl,
  recreateProjectsTestDatabase,
} from './helpers.js'

const databaseUrl = loadProjectsTestDatabaseUrl()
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
const service = new ProjectService(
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
const taskService = new TaskService(
  new TaskRepository(db),
  service,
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
  taskService,
  new CommentRepository(db),
  activityRepository,
  new DatabaseTransactionService(db),
  outbox,
  storageStub,
)

beforeAll(async () => {
  await recreateProjectsTestDatabase(databaseUrl)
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
  await dropProjectsTestDatabase(databaseUrl)
})

describe('ProjectService 创建与列表集成', () => {
  it('创建项目自动写入 owner 成员行，列表只返回当前用户参与的项目并带角色', async () => {
    const dto = await service.create(
      'u1',
      createProjectSchema.parse({ name: '  协作项目  ', description: '说明' }),
    )
    expect(dto).toMatchObject({
      name: '协作项目',
      description: '说明',
      status: 'active',
      ownerId: 'u1',
      role: 'owner',
    })
    expect(dto.id).toMatch(/^[0-9a-f-]{36}$/)

    const members = await db.select().from(schema.projectMember)
    expect(members).toHaveLength(1)
    expect(members[0]).toMatchObject({ projectId: dto.id, userId: 'u1', role: 'owner' })

    const u1List = await service.list('u1', projectListQuerySchema.parse({}))
    expect(u1List).toEqual({
      items: [dto],
      total: 1,
      page: 1,
      pageSize: 20,
    })

    const u2List = await service.list('u2', projectListQuerySchema.parse({}))
    expect(u2List.items).toEqual([])
    expect(u2List.total).toBe(0)
  })

  it('列表支持 status 筛选、分页与稳定排序（createdAt 相同按 id asc）', async () => {
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 19, 10, minutes))
    await db.insert(schema.project).values([
      {
        id: 'p-b',
        ownerId: 'u1',
        name: 'B',
        status: 'active',
        createdAt: at(1),
        updatedAt: at(1),
      },
      {
        id: 'p-a',
        ownerId: 'u1',
        name: 'A',
        status: 'active',
        createdAt: at(1),
        updatedAt: at(1),
      },
      {
        id: 'p-c',
        ownerId: 'u1',
        name: 'C',
        status: 'archived',
        createdAt: at(2),
        updatedAt: at(2),
      },
    ])
    await db.insert(schema.projectMember).values([
      { projectId: 'p-a', userId: 'u1', role: 'owner' },
      { projectId: 'p-b', userId: 'u1', role: 'owner' },
      { projectId: 'p-c', userId: 'u1', role: 'owner' },
    ])

    const archived = await service.list('u1', projectListQuerySchema.parse({ status: 'archived' }))
    expect(archived.items.map((item) => item.id)).toEqual(['p-c'])
    expect(archived.total).toBe(1)

    const byDefault = await service.list('u1', projectListQuerySchema.parse({}))
    expect(byDefault.items.map((item) => item.id)).toEqual(['p-c', 'p-a', 'p-b'])

    const asc = await service.list(
      'u1',
      projectListQuerySchema.parse({ sortBy: 'createdAt', sortOrder: 'asc' }),
    )
    expect(asc.items.map((item) => item.id)).toEqual(['p-a', 'p-b', 'p-c'])

    const secondPage = await service.list(
      'u1',
      projectListQuerySchema.parse({ page: '2', pageSize: '2' }),
    )
    expect(secondPage.items.map((item) => item.id)).toEqual(['p-b'])
    expect(secondPage.total).toBe(3)
    expect(secondPage.page).toBe(2)
    expect(secondPage.pageSize).toBe(2)
  })

  it('全局过滤器按语言翻译项目不存在文案', () => {
    expect(translate(MessageKey.ProjectNotFound, { lang: 'zh-CN' })).toBe('项目不存在')
    expect(translate(MessageKey.ProjectNotFound, { lang: 'en-US' })).toBe('Project not found')
  })
})

describe('ProjectService 权限集成', () => {
  beforeEach(async () => {
    await db.insert(schema.project).values({
      id: 'p1',
      ownerId: 'u1',
      name: 'u1 的项目',
      status: 'active',
    })
    await db.insert(schema.projectMember).values({
      projectId: 'p1',
      userId: 'u1',
      role: 'owner',
    })
  })

  it('非成员访问项目 get / update / remove 均返回 404', async () => {
    await expect(service.get('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    await expect(service.update('u2', 'p1', { name: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    await expect(service.remove('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('普通成员可查看项目，但 update / remove 返回 403', async () => {
    await db.insert(schema.projectMember).values({
      projectId: 'p1',
      userId: 'u2',
      role: 'member',
    })

    await expect(service.get('u2', 'p1')).resolves.toMatchObject({
      id: 'p1',
      role: 'member',
      ownerId: 'u1',
    })
    await expect(service.update('u2', 'p1', { name: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: 403,
    })
    await expect(service.remove('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: 403,
    })

    const rows = await db.select().from(schema.project)
    expect(rows[0]?.name).toBe('u1 的项目')
  })

  it('assertMember / isMember 按成员关系判断', async () => {
    await expect(service.assertMember('p1', 'u1')).resolves.toBe('owner')
    await expect(service.assertMember('p1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    await expect(service.isMember('p1', 'u1')).resolves.toBe(true)
    await expect(service.isMember('p1', 'u2')).resolves.toBe(false)
  })
})

describe('ProjectService 更新与删除集成', () => {
  const oldUpdatedAt = new Date('2026-01-01T00:00:00.000Z')

  beforeEach(async () => {
    await db.insert(schema.project).values({
      id: 'p1',
      ownerId: 'u1',
      name: '旧名称',
      description: '旧描述',
      status: 'active',
      createdAt: oldUpdatedAt,
      updatedAt: oldUpdatedAt,
    })
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p1', userId: 'u2', role: 'member' },
    ])
  })

  it('owner 更新名称 / 描述置 null / status archived 生效且刷新 updatedAt', async () => {
    const dto = await service.update('u1', 'p1', {
      name: '新名称',
      description: null,
      status: 'archived',
    })

    expect(dto).toMatchObject({
      id: 'p1',
      name: '新名称',
      description: null,
      status: 'archived',
      ownerId: 'u1',
      role: 'owner',
    })
    expect(new Date(dto.updatedAt).getTime()).toBeGreaterThan(oldUpdatedAt.getTime())

    const row = await service.get('u1', 'p1')
    expect(row).toMatchObject({
      name: '新名称',
      description: null,
      status: 'archived',
    })
  })

  it('删除项目后 get 返回 404 且成员关系被级联删除', async () => {
    await expect(service.remove('u1', 'p1')).resolves.toBeUndefined()

    await expect(service.get('u1', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
    expect(await db.select().from(schema.project)).toHaveLength(0)
    expect(await db.select().from(schema.projectMember)).toHaveLength(0)
  })
})

describe('ProjectService 成员管理集成', () => {
  beforeEach(async () => {
    await db.insert(schema.project).values({
      id: 'p1',
      ownerId: 'u1',
      name: 'u1 的项目',
      status: 'active',
    })
    await db.insert(schema.projectMember).values({
      projectId: 'p1',
      userId: 'u1',
      role: 'owner',
    })
  })

  it('owner 按邮箱（大小写与空格规范化）添加成员，列表返回 owner 在前及完整信息', async () => {
    const added = await service.addMember(
      'u1',
      'p1',
      addProjectMemberSchema.parse({ email: '  U2@Example.COM ' }),
    )
    expect(added).toMatchObject({
      projectId: 'p1',
      userId: 'u2',
      email: 'u2@example.com',
      name: 'User 2',
      role: 'member',
    })
    expect(added.joinedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const members = await service.listMembers('u1', 'p1')
    expect(members.map((member) => member.userId)).toEqual(['u1', 'u2'])
    expect(members[0]).toMatchObject({
      projectId: 'p1',
      userId: 'u1',
      email: 'u1@example.com',
      name: 'User 1',
      role: 'owner',
    })
    expect(members[1]).toEqual(added)

    const u2Projects = await service.list('u2', projectListQuerySchema.parse({}))
    expect(u2Projects.items.map((item) => item.id)).toEqual(['p1'])
    expect(u2Projects.items[0]?.role).toBe('member')
  })

  it('成员 DTO 返回用户头像地址，无头像时返回 null', async () => {
    await db
      .update(schema.user)
      .set({ image: 'avatars/u2/avatar.webp' })
      .where(eq(schema.user.id, 'u2'))

    const added = await service.addMember(
      'u1',
      'p1',
      addProjectMemberSchema.parse({ email: 'u2@example.com' }),
    )
    expect(added.imageUrl).toBe('http://media.test/avatars/u2/avatar.webp')

    const members = await service.listMembers('u1', 'p1')
    expect(members.find((member) => member.userId === 'u2')?.imageUrl).toBe(
      'http://media.test/avatars/u2/avatar.webp',
    )
    expect(members.find((member) => member.userId === 'u1')?.imageUrl).toBeNull()
  })

  it('重复添加成员返回 409，目标邮箱用户不存在返回 404', async () => {
    await service.addMember('u1', 'p1', addProjectMemberSchema.parse({ email: 'u2@example.com' }))
    await expect(
      service.addMember('u1', 'p1', addProjectMemberSchema.parse({ email: 'u2@example.com' })),
    ).rejects.toMatchObject({
      code: ErrorCode.ProjectMemberExists,
      messageKey: MessageKey.ProjectMemberExists,
      status: 409,
    })

    await expect(
      service.addMember('u1', 'p1', addProjectMemberSchema.parse({ email: 'missing@example.com' })),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectUserNotFound,
      status: 404,
    })
  })

  it('非 owner 成员添加 / 移除成员返回 403', async () => {
    await service.addMember('u1', 'p1', addProjectMemberSchema.parse({ email: 'u2@example.com' }))

    await expect(
      service.addMember('u2', 'p1', addProjectMemberSchema.parse({ email: 'u3@example.com' })),
    ).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: 403,
    })
    await expect(service.removeMember('u2', 'p1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: 403,
    })
    const members = await db.select().from(schema.projectMember)
    expect(members.map((member) => member.userId).sort()).toEqual(['u1', 'u2'])
  })

  it('非成员查询成员列表返回 404', async () => {
    await expect(service.listMembers('u3', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('owner 移除自己返回 409，移除不存在成员返回 404', async () => {
    await expect(service.removeMember('u1', 'p1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.ProjectOwnerCannotBeRemoved,
      messageKey: MessageKey.ProjectOwnerCannotBeRemoved,
      status: 409,
    })
    await expect(service.removeMember('u1', 'p1', 'u3')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectMemberNotFound,
      status: 404,
    })
  })

  it('owner 移除成员后列表仅剩 owner，被移除用户访问项目返回 404', async () => {
    await service.addMember('u1', 'p1', addProjectMemberSchema.parse({ email: 'u2@example.com' }))

    await expect(service.removeMember('u1', 'p1', 'u2')).resolves.toBeUndefined()

    const members = await service.listMembers('u1', 'p1')
    expect(members.map((member) => member.userId)).toEqual(['u1'])
    await expect(service.get('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('全局过滤器按语言翻译成员相关错误文案', () => {
    expect(translate(MessageKey.ProjectUserNotFound, { lang: 'zh-CN' })).toBe('用户不存在')
    expect(translate(MessageKey.ProjectMemberNotFound, { lang: 'zh-CN' })).toBe('项目成员不存在')
    expect(translate(MessageKey.ProjectMemberExists, { lang: 'zh-CN' })).toBe('该用户已是项目成员')
    expect(translate(MessageKey.ProjectOwnerCannotBeRemoved, { lang: 'zh-CN' })).toBe(
      '项目所有者不能被移除',
    )
    expect(translate(MessageKey.ProjectUserNotFound, { lang: 'en-US' })).toBe('User not found')
    expect(translate(MessageKey.ProjectOwnerCannotBeRemoved, { lang: 'en-US' })).toBe(
      'Project owner cannot be removed',
    )
  })
})

describe('ProjectService 移除成员与任务负责人联动集成', () => {
  const oldUpdatedAt = new Date('2026-01-01T00:00:00.000Z')

  beforeEach(async () => {
    await db.insert(schema.project).values([
      { id: 'p1', ownerId: 'u1', name: '项目一' },
      { id: 'p2', ownerId: 'u1', name: '项目二' },
    ])
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p1', userId: 'u2', role: 'member' },
      { projectId: 'p2', userId: 'u1', role: 'owner' },
      { projectId: 'p2', userId: 'u2', role: 'member' },
    ])
  })

  it('移除成员后其负责的项目任务负责人置空并刷新 updatedAt，不影响其他任务', async () => {
    await db.insert(schema.task).values([
      {
        id: 't1',
        userId: 'u1',
        projectId: 'p1',
        assigneeId: 'u2',
        title: '被分配任务',
        createdAt: oldUpdatedAt,
        updatedAt: oldUpdatedAt,
      },
      {
        id: 't2',
        userId: 'u2',
        projectId: 'p1',
        assigneeId: 'u1',
        title: '其他负责人任务',
        createdAt: oldUpdatedAt,
        updatedAt: oldUpdatedAt,
      },
      {
        id: 't-other',
        userId: 'u1',
        projectId: 'p2',
        assigneeId: 'u2',
        title: '其他项目任务',
        createdAt: oldUpdatedAt,
        updatedAt: oldUpdatedAt,
      },
    ])

    await expect(service.removeMember('u1', 'p1', 'u2')).resolves.toBeUndefined()

    const rows = await db.select().from(schema.task)
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get('t1')?.assigneeId).toBeNull()
    expect(byId.get('t1')?.updatedAt.getTime()).toBeGreaterThan(oldUpdatedAt.getTime())
    expect(byId.get('t2')?.assigneeId).toBe('u1')
    expect(byId.get('t2')?.updatedAt.toISOString()).toBe(oldUpdatedAt.toISOString())
    expect(byId.get('t-other')?.assigneeId).toBe('u2')
    expect(byId.get('t-other')?.updatedAt.toISOString()).toBe(oldUpdatedAt.toISOString())
  })
})

describe('ProjectService 项目活动流集成', () => {
  beforeEach(async () => {
    await db.insert(schema.project).values({ id: 'p1', ownerId: 'u1', name: '项目一' })
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p1', userId: 'u2', role: 'member' },
    ])
  })

  it('项目成员可查询包含任务创建、更新与评论的项目活动，非成员返回 404', async () => {
    const task = await taskService.create('u2', {
      title: '成员任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })
    await taskService.update('u2', task.id, { status: 'in_progress' })
    const comment = await commentService.create('u1', task.id, { content: '评论' })

    const result = await service.listActivities('u2', 'p1', activityListQuerySchema.parse({}))
    expect(result.items).toHaveLength(3)
    expect(result.nextCursor).toBeNull()
    expect(result.items.map((item) => item.type).sort()).toEqual([
      'comment_created',
      'task_created',
      'task_updated',
    ])
    expect(result.items.every((item) => (item.actorName?.length ?? 0) > 0)).toBe(true)
    expect(result.items.find((item) => item.type === 'task_created')).toMatchObject({
      projectId: 'p1',
      taskId: task.id,
      actorId: 'u2',
      actorName: 'User 2',
      data: { taskId: task.id, title: '成员任务' },
    })
    expect(result.items.find((item) => item.type === 'task_updated')?.data).toMatchObject({
      taskId: task.id,
      title: '成员任务',
      changes: [{ field: 'status', from: 'todo', to: 'in_progress' }],
    })
    expect(result.items.find((item) => item.type === 'comment_created')).toMatchObject({
      projectId: 'p1',
      taskId: task.id,
      actorId: 'u1',
      actorName: 'User 1',
      data: { taskId: task.id, title: '成员任务', commentId: comment.id },
    })

    await expect(
      service.listActivities('u3', 'p1', activityListQuerySchema.parse({})),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: 404,
    })
  })

  it('删除项目后项目活动被级联清理', async () => {
    const task = await taskService.create('u1', {
      title: '任务',
      status: 'todo',
      priority: 'medium',
      projectId: 'p1',
    })
    await commentService.create('u1', task.id, { content: '评论' })
    expect(await db.select().from(schema.activity)).toHaveLength(2)

    await service.remove('u1', 'p1')
    expect(await db.select().from(schema.activity)).toHaveLength(0)
  })
})

describe('ProjectService 并发成员写入集成', () => {
  it('并发重复添加同一成员只有一次成功，另一次返回 409', async () => {
    const project = await service.create('u1', createProjectSchema.parse({ name: '并发成员项目' }))

    const results = await Promise.allSettled([
      service.addMember('u1', project.id, { email: 'u2@example.com' }),
      service.addMember('u1', project.id, { email: 'u2@example.com' }),
    ])

    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((item) => item.status === 'rejected')
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: ErrorCode.ProjectMemberExists, status: HttpStatus.CONFLICT },
    })
    const members = await db.select().from(schema.projectMember)
    expect(members.filter((item) => item.userId === 'u2')).toHaveLength(1)
  })
})

describe('ProjectService 创建幂等集成', () => {
  it('同 key 同请求返回同一项目且只落库一条项目', async () => {
    const input = { name: '幂等项目', status: 'active' as const, orgId: null }
    const first = await service.create('u1', input, 'project-create-key-1')
    const second = await service.create('u1', input, 'project-create-key-1')

    expect(second.id).toBe(first.id)
    expect(await db.select().from(schema.project)).toHaveLength(1)
    expect(await db.select().from(schema.idempotencyKey)).toHaveLength(1)
  })

  it('同 key 不同名称创建返回 409 且不新增项目', async () => {
    await service.create(
      'u1',
      { name: '原名称', status: 'active', orgId: null },
      'project-create-key-2',
    )

    await expect(
      service.create(
        'u1',
        { name: '新名称', status: 'active', orgId: null },
        'project-create-key-2',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.IdempotencyKeyConflict,
      status: HttpStatus.CONFLICT,
    })
    expect(await db.select().from(schema.project)).toHaveLength(1)
  })
})

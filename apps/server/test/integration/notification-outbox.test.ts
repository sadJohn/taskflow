import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { createProjectSchema, type NotificationJobPayload } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
import { NotificationOutboxRepository } from '../../src/modules/notifications/outbox/notification-outbox.repository.js'
import { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import type { NotificationEnqueuer } from '../../src/modules/notifications/queue/notification-enqueuer.js'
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
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('outbox')
const { db, pool } = createDatabase(databaseUrl)

let enqueueResult = false
const enqueued: NotificationJobPayload[] = []
const fakeEnqueuer: NotificationEnqueuer = {
  enqueue: async (payload) => {
    enqueued.push(payload)
    return enqueueResult
  },
}

const activityRepository = new ActivityRepository(db)
const disabledTaskCache = new TaskCacheService(
  new CacheService(
    { enabled: false, getClient: () => null } as unknown as RedisService,
    new SingleflightService(),
  ),
)
const transactions = new DatabaseTransactionService(db)
const idempotencyService = new IdempotencyService(new IdempotencyRepository(db), transactions)
const projectService = new ProjectService(
  new ProjectRepository(db),
  new ProjectMemberRepository(db),
  activityRepository,
  new CacheHelperService(disabledTaskCache, createDashboardCacheStub()),
  transactions,
  idempotencyService,
  storageStub,
  createOrganizationServiceStub(),
  createOwnershipNotifier(db),
)
const outboxRepository = new NotificationOutboxRepository(db)
const outboxService = new NotificationOutboxService(outboxRepository, fakeEnqueuer)
const taskService = new TaskService(
  new TaskRepository(db),
  projectService,
  activityRepository,
  disabledTaskCache,
  createDashboardCacheStub(),
  transactions,
  idempotencyService,
  outboxService,
  new TaskAttachmentRepository(db),
  storageStub,
)
const commentService = new CommentService(
  taskService,
  new CommentRepository(db),
  activityRepository,
  transactions,
  outboxService,
  storageStub,
)

async function createProjectWithMember() {
  const project = await projectService.create(
    'u1',
    createProjectSchema.parse({ name: 'Outbox 项目' }),
  )
  // 直接写成员关系，避免混入 project_member_added 通知干扰本文件对任务 Outbox 的断言
  await db
    .insert(schema.projectMember)
    .values({ projectId: project.id, userId: 'u2', role: 'member' })
  return project
}

async function outboxRows() {
  return db.select().from(schema.notificationOutbox)
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "notification_outbox", "notification", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
  enqueueResult = false
  enqueued.length = 0
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('通知 Outbox 集成', () => {
  it('入队失败时业务成功且 Outbox 保留 pending，恢复后 flush 补发', async () => {
    const project = await createProjectWithMember()
    const task = await taskService.create('u1', {
      title: 'Outbox 任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })

    const updated = await taskService.update('u1', task.id, { assigneeId: 'u2' })

    expect(updated.assigneeId).toBe('u2')
    const activities = await db.select().from(schema.activity)
    expect(activities.filter((row) => row.type === 'task_updated')).toHaveLength(1)

    const pendingRows = await outboxRows()
    expect(pendingRows).toHaveLength(1)
    expect(pendingRows[0]).toMatchObject({ publishedAt: null })
    expect(pendingRows[0]?.attempts).toBeGreaterThanOrEqual(1)
    expect(pendingRows[0]?.lastError).toBeTruthy()
    expect(enqueued).toHaveLength(1)

    enqueueResult = true
    await expect(outboxService.flushPending()).resolves.toEqual({ published: 1, failed: 0 })

    const publishedRows = await outboxRows()
    expect(publishedRows).toHaveLength(1)
    expect(publishedRows[0]?.publishedAt).not.toBeNull()
    expect(enqueued.at(-1)).toMatchObject({
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: task.id,
      dedupeKey: `task_assigned:${task.id}:${updated.updatedAt}`,
    })

    const countAfterPublish = enqueued.length
    await expect(outboxService.flushPending()).resolves.toEqual({ published: 0, failed: 0 })
    expect(enqueued).toHaveLength(countAfterPublish)
  })

  it('评论为每个接收者暂存 Outbox 并在提交后发布', async () => {
    const project = await createProjectWithMember()
    await projectService.addMember('u1', project.id, { email: 'u3@example.com' })
    enqueueResult = true
    const task = await taskService.create('u1', {
      title: '评论任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
      assigneeId: 'u2',
    })
    await db.delete(schema.notificationOutbox)
    enqueued.length = 0

    enqueueResult = false
    await commentService.create('u3', task.id, { content: '进展如何' })

    const pendingRows = await outboxRows()
    expect(pendingRows).toHaveLength(2)
    expect(pendingRows.map((row) => row.payload.type)).toEqual(['task_commented', 'task_commented'])
    expect(pendingRows.map((row) => row.payload.recipientId).sort()).toEqual(['u1', 'u2'])
    expect(pendingRows.every((row) => row.publishedAt === null)).toBe(true)

    enqueueResult = true
    await expect(outboxService.flushPending()).resolves.toEqual({ published: 2, failed: 0 })

    const publishedRows = await outboxRows()
    expect(publishedRows.every((row) => row.publishedAt !== null)).toBe(true)
    expect(
      enqueued
        .slice(-2)
        .map((payload) => payload.type)
        .every((type) => type === 'task_commented'),
    ).toBe(true)
  })

  it('成员变更通知走 Outbox 暂存，入队失败后可由 flush 补发', async () => {
    const project = await createProjectWithMember()
    enqueueResult = false
    await projectService.addMember('u1', project.id, { email: 'u3@example.com' })

    const pendingRows = await outboxRows()
    expect(pendingRows).toHaveLength(1)
    expect(pendingRows[0]?.payload).toMatchObject({
      recipientId: 'u3',
      type: 'project_member_added',
      taskId: null,
      data: { projectTitle: 'Outbox 项目', actorId: 'u1' },
    })
    expect(pendingRows[0]?.publishedAt).toBeNull()

    enqueueResult = true
    await expect(outboxService.flushPending()).resolves.toEqual({ published: 1, failed: 0 })
    expect((await outboxRows())[0]?.publishedAt).not.toBeNull()
  })

  it('Outbox 暂存失败使业务事务回滚', async () => {
    const project = await createProjectWithMember()
    const task = await taskService.create('u1', {
      title: '回滚任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })
    const failingOutbox = {
      stage: async () => {
        throw new Error('outbox down')
      },
      publish: async () => undefined,
    } as unknown as NotificationOutboxService
    const failingTaskService = new TaskService(
      new TaskRepository(db),
      projectService,
      activityRepository,
      disabledTaskCache,
      createDashboardCacheStub(),
      new DatabaseTransactionService(db),
      idempotencyService,
      failingOutbox,
      new TaskAttachmentRepository(db),
      storageStub,
    )

    await expect(failingTaskService.update('u1', task.id, { assigneeId: 'u2' })).rejects.toThrow(
      'outbox down',
    )

    const [taskRow] = await db.select().from(schema.task).where(eq(schema.task.id, task.id))
    expect(taskRow?.assigneeId).toBeNull()
    const taskActivities = await db
      .select()
      .from(schema.activity)
      .where(eq(schema.activity.type, 'task_updated'))
    expect(taskActivities).toHaveLength(0)

    const failingCommentService = new CommentService(
      taskService,
      new CommentRepository(db),
      activityRepository,
      new DatabaseTransactionService(db),
      failingOutbox,
      storageStub,
    )
    await expect(
      failingCommentService.create('u2', task.id, { content: '回滚评论' }),
    ).rejects.toThrow('outbox down')

    expect(await db.select().from(schema.comment)).toHaveLength(0)
    const commentActivities = await db
      .select()
      .from(schema.activity)
      .where(eq(schema.activity.type, 'comment_created'))
    expect(commentActivities).toHaveLength(0)
  })

  it('同一 Outbox 行并发重复发布不产生额外业务副作用', async () => {
    const project = await createProjectWithMember()
    const task = await taskService.create('u1', {
      title: '并发发布任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })
    await taskService.update('u1', task.id, { assigneeId: 'u2' })
    expect(await outboxRows()).toHaveLength(1)
    const attemptsBeforeRetry = enqueued.length

    enqueueResult = true
    const results = await Promise.all([outboxService.flushPending(), outboxService.flushPending()])
    const publishedTotal = results.reduce((sum, result) => sum + result.published, 0)
    expect(publishedTotal).toBeGreaterThanOrEqual(1)
    expect(publishedTotal).toBeLessThanOrEqual(2)
    // at-least-once：并发 relay 可能各入队一次，业务侧由通知唯一约束兜底
    expect(enqueued.length).toBeGreaterThanOrEqual(attemptsBeforeRetry + 1)
    expect(enqueued.length).toBeLessThanOrEqual(attemptsBeforeRetry + 2)

    const rows = await outboxRows()
    expect(rows).toHaveLength(1)
    expect(rows[0]?.publishedAt).not.toBeNull()

    const countAfterConcurrentFlush = enqueued.length
    await expect(outboxService.flushPending()).resolves.toEqual({ published: 0, failed: 0 })
    expect(enqueued).toHaveLength(countAfterConcurrentFlush)
  })
})

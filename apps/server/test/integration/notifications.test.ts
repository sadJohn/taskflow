import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { createProjectSchema, type NotificationJobPayload } from '@repo/shared'
import { type Job, Queue, Worker } from 'bullmq'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Redis } from 'ioredis'
import type { PinoLogger } from 'nestjs-pino'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { parseBullConnection } from '../../src/modules/jobs/bull-connection.js'
import { DEFAULT_JOB_OPTIONS } from '../../src/modules/jobs/jobs.constants.js'
import { NotificationRepository } from '../../src/modules/notifications/notification.repository.js'
import { NotificationService } from '../../src/modules/notifications/notification.service.js'
import { NotificationJobRepository } from '../../src/modules/notifications/notification-job.repository.js'
import { NotificationOutboxRepository } from '../../src/modules/notifications/outbox/notification-outbox.repository.js'
import { NotificationOutboxService } from '../../src/modules/notifications/outbox/notification-outbox.service.js'
import { NotificationProcessor } from '../../src/modules/notifications/queue/notification.processor.js'
import {
  NOTIFICATION_JOB_NAMES,
  NOTIFICATION_QUEUE,
} from '../../src/modules/notifications/queue/notification-queue.constants.js'
import { NotificationQueueService } from '../../src/modules/notifications/queue/notification-queue.service.js'
import { ProjectRepository } from '../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../src/modules/projects/project.service.js'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { SseEvents } from '../../src/modules/sse/sse-events.js'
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

const databaseUrl = loadScopedTestDatabaseUrl('notifications')
const redisUrl = loadTestRedisUrl(11)
const { db, pool } = createDatabase(databaseUrl)
const connection = parseBullConnection(redisUrl)
const redis = new Redis(redisUrl)
const queue = new Queue(NOTIFICATION_QUEUE, { connection })

const activityRepository = new ActivityRepository(db)
const notificationRepository = new NotificationRepository(db)
const notificationService = new NotificationService(notificationRepository)
const notificationJobRepository = new NotificationJobRepository(db)
const sseEvents = new SseEvents()
const emitSpy = vi.spyOn(sseEvents, 'emit')
const processor = new NotificationProcessor(
  notificationService,
  notificationJobRepository,
  sseEvents,
  { runInContext: (fn: () => unknown) => fn() } as unknown as PinoLogger,
)
const jobOf = (data: NotificationJobPayload) =>
  ({
    id: 'j-dup',
    name: NOTIFICATION_JOB_NAMES.SendNotification,
    data,
    opts: { attempts: 3 },
  }) as unknown as Job
const notificationQueueService = new NotificationQueueService(queue)
const notificationOutboxService = new NotificationOutboxService(
  new NotificationOutboxRepository(db),
  notificationQueueService,
)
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
const taskService = new TaskService(
  new TaskRepository(db),
  projectService,
  activityRepository,
  disabledTaskCache,
  createDashboardCacheStub(),
  new DatabaseTransactionService(db),
  idempotencyService,
  notificationOutboxService,
  new TaskAttachmentRepository(db),
  storageStub,
)
const commentService = new CommentService(
  taskService,
  new CommentRepository(db),
  activityRepository,
  new DatabaseTransactionService(db),
  notificationOutboxService,
  storageStub,
)

let worker: Worker

async function notificationsFor(userId: string) {
  return db.select().from(schema.notification).where(eq(schema.notification.userId, userId))
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
  await redis.ping()
  await clearRedisPrefix(redis, 'bull:')
  worker = new Worker(NOTIFICATION_QUEUE, async (job) => processor.process(job), {
    connection: parseBullConnection(redisUrl),
    concurrency: 1,
  })
  await worker.waitUntilReady()
})

beforeEach(async () => {
  emitSpy.mockReset()
  await db.execute(
    sql`TRUNCATE TABLE "notification_outbox", "notification", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await worker.close()
  await queue.close()
  await clearRedisPrefix(redis, 'bull:')
  await closeRedisClient(redis)
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('异步通知端到端', () => {
  it('任务分配给他人后通过队列写入 task_assigned 通知', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '协作项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await taskService.create('u1', {
      title: '项目任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
    })

    const updated = await taskService.update('u1', task.id, { assigneeId: 'u2' })

    await vi.waitFor(
      async () => {
        expect(await notificationsFor('u2')).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )

    const rows = await notificationsFor('u2')
    expect(rows[0]).toMatchObject({
      userId: 'u2',
      type: 'task_assigned',
      taskId: task.id,
      data: { taskId: task.id, title: '项目任务', actorId: 'u1' },
      dedupeKey: `task_assigned:${task.id}:${updated.updatedAt}`,
    })
    await vi.waitFor(
      () => {
        expect(emitSpy).toHaveBeenCalledWith('notification.publish', {
          userId: 'u2',
          notification: expect.objectContaining({
            type: 'task_assigned',
            taskId: task.id,
            data: { taskId: task.id, title: '项目任务', actorId: 'u1' },
          }),
        })
      },
      { timeout: 5000, interval: 20 },
    )
    expect(await notificationsFor('u1')).toEqual([])
  })

  it('评论创建后通知任务归属人与负责人并排除评论作者', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '协作项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    const task = await taskService.create('u1', {
      title: '评论任务',
      status: 'todo',
      priority: 'medium',
      projectId: project.id,
      assigneeId: 'u2',
    })
    // 等待创建任务触发的分配通知处理完成，避免干扰评论通知断言
    await vi.waitFor(
      async () => {
        expect(await notificationsFor('u2')).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )

    const firstComment = await commentService.create('u2', task.id, { content: '进展如何' })
    await vi.waitFor(
      async () => {
        const comments = (await notificationsFor('u1')).filter(
          (row) => row.type === 'task_commented',
        )
        expect(comments).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )
    const u1Comments = (await notificationsFor('u1')).filter((row) => row.type === 'task_commented')
    expect(u1Comments[0]).toMatchObject({
      userId: 'u1',
      type: 'task_commented',
      taskId: task.id,
      dedupeKey: `task_commented:${firstComment.id}`,
      data: {
        taskId: task.id,
        title: '评论任务',
        commentId: firstComment.id,
        actorId: 'u2',
      },
    })
    expect((await notificationsFor('u2')).filter((row) => row.type === 'task_commented')).toEqual(
      [],
    )

    const secondComment = await commentService.create('u1', task.id, { content: '已推进' })
    await vi.waitFor(
      async () => {
        const comments = (await notificationsFor('u2')).filter(
          (row) => row.type === 'task_commented',
        )
        expect(comments).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )
    const u2Comments = (await notificationsFor('u2')).filter((row) => row.type === 'task_commented')
    expect(u2Comments[0]).toMatchObject({
      userId: 'u2',
      type: 'task_commented',
      taskId: task.id,
      dedupeKey: `task_commented:${secondComment.id}`,
      data: {
        taskId: task.id,
        title: '评论任务',
        commentId: secondComment.id,
        actorId: 'u1',
      },
    })
  })

  it('相同通知负载被处理器重复执行时只写入一条且第二次成功跳过', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '协作项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await db.insert(schema.task).values({
      id: 't-idempotent',
      userId: 'u1',
      projectId: project.id,
      assigneeId: 'u2',
      title: '幂等任务',
    })
    const payload: NotificationJobPayload = {
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: 't-idempotent',
      dedupeKey: 'task_assigned:t-idempotent:2026-12-19T10:00:00.000Z',
      data: { taskId: 't-idempotent', title: '幂等任务', actorId: 'u1' },
    }
    const job = {
      id: 'j-duplicate',
      name: NOTIFICATION_JOB_NAMES.SendNotification,
      data: payload,
      opts: { attempts: 3 },
    } as unknown as Job

    await expect(processor.process(job)).resolves.toBeUndefined()
    await expect(processor.process(job)).resolves.toBeUndefined()

    const rows = await db
      .select()
      .from(schema.notification)
      .where(eq(schema.notification.dedupeKey, payload.dedupeKey))
    expect(rows).toHaveLength(1)
  })

  it('重复投递同一 dedupeKey 不重复推送实时通知', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '去重推送项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await db.insert(schema.task).values({
      id: 't-realtime-dup',
      userId: 'u1',
      projectId: project.id,
      assigneeId: 'u2',
      title: '去重推送任务',
    })
    const payload: NotificationJobPayload = {
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: 't-realtime-dup',
      dedupeKey: 'task_assigned:t-realtime-dup:2026-12-19T10:00:00.000Z',
      data: { taskId: 't-realtime-dup', title: '去重推送任务', actorId: 'u1' },
    }

    await expect(processor.process(jobOf(payload))).resolves.toBeUndefined()
    expect(emitSpy).toHaveBeenCalledTimes(1)
    await expect(processor.process(jobOf(payload))).resolves.toBeUndefined()
    expect(emitSpy).toHaveBeenCalledTimes(1)
  })

  it('同一负载重复入队两次只产生一条通知', async () => {
    const project = await projectService.create(
      'u1',
      createProjectSchema.parse({ name: '协作项目' }),
    )
    await projectService.addMember('u1', project.id, { email: 'u2@example.com' })
    await db.insert(schema.task).values({
      id: 't-queue-dup',
      userId: 'u1',
      projectId: project.id,
      assigneeId: 'u2',
      title: '队列幂等任务',
    })
    const payload: NotificationJobPayload = {
      recipientId: 'u2',
      type: 'task_assigned',
      taskId: 't-queue-dup',
      dedupeKey: 'task_assigned:t-queue-dup:2026-12-19T10:00:00.000Z',
      data: { taskId: 't-queue-dup', title: '队列幂等任务', actorId: 'u1' },
    }

    await queue.add(NOTIFICATION_JOB_NAMES.SendNotification, payload, DEFAULT_JOB_OPTIONS)
    await queue.add(NOTIFICATION_JOB_NAMES.SendNotification, payload, DEFAULT_JOB_OPTIONS)

    await vi.waitFor(
      async () => {
        const rows = await db
          .select()
          .from(schema.notification)
          .where(eq(schema.notification.taskId, 't-queue-dup'))
        expect(rows).toHaveLength(1)
        const counts = await queue.getJobCounts('active', 'waiting', 'delayed')
        expect((counts.active ?? 0) + (counts.waiting ?? 0) + (counts.delayed ?? 0)).toBe(0)
      },
      { timeout: 5000, interval: 30 },
    )

    const rows = await db
      .select()
      .from(schema.notification)
      .where(eq(schema.notification.taskId, 't-queue-dup'))
    expect(rows).toHaveLength(1)
  })
})

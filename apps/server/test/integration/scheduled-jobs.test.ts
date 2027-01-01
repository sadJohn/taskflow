import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { Queue, Worker } from 'bullmq'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Redis } from 'ioredis'
import type { PinoLogger } from 'nestjs-pino'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBullConnection } from '../../src/modules/jobs/bull-connection.js'
import { NotificationRepository } from '../../src/modules/notifications/notification.repository.js'
import { NotificationService } from '../../src/modules/notifications/notification.service.js'
import { NotificationJobRepository } from '../../src/modules/notifications/notification-job.repository.js'
import { NotificationProcessor } from '../../src/modules/notifications/queue/notification.processor.js'
import { NOTIFICATION_QUEUE } from '../../src/modules/notifications/queue/notification-queue.constants.js'
import { NotificationQueueService } from '../../src/modules/notifications/queue/notification-queue.service.js'
import type { NotificationRealtimeService } from '../../src/modules/realtime/notification-realtime.service.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import { DailySummaryService } from '../../src/modules/schedules/daily-summary/daily-summary.service.js'
import { DueTaskScanService } from '../../src/modules/schedules/due-task-scan/due-task-scan.service.js'
import { JobSchedulerService } from '../../src/modules/schedules/job-scheduler.service.js'
import { SCHEDULE_QUEUE, SCHEDULER_IDS } from '../../src/modules/schedules/schedule.constants.js'
import { TaskAttachmentCleanupRepository } from '../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.repository.js'
import { TaskAttachmentCleanupService } from '../../src/modules/schedules/task-attachment-cleanup/task-attachment-cleanup.service.js'
import { TaskImageCleanupRepository } from '../../src/modules/schedules/task-image-cleanup/task-image-cleanup.repository.js'
import { TaskImageCleanupService } from '../../src/modules/schedules/task-image-cleanup/task-image-cleanup.service.js'
import type { StorageService } from '../../src/modules/storage/storage.service.js'
import {
  clearRedisPrefix,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  loadTestRedisUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('schedule')
const redisUrl = loadTestRedisUrl(10)
const { db, pool } = createDatabase(databaseUrl)
const redis = new Redis(redisUrl)
const notificationQueue = new Queue(NOTIFICATION_QUEUE, {
  connection: parseBullConnection(redisUrl),
})
const notificationRepository = new NotificationRepository(db)
const notificationService = new NotificationService(notificationRepository)
const notificationJobRepository = new NotificationJobRepository(db)
const notificationProcessor = new NotificationProcessor(
  notificationService,
  notificationJobRepository,
  { publishNotification: vi.fn() } as unknown as NotificationRealtimeService,
  { runInContext: (fn: () => unknown) => fn() } as unknown as PinoLogger,
)
const notificationQueueService = new NotificationQueueService(notificationQueue)
const dueTaskScan = new DueTaskScanService(
  notificationJobRepository,
  notificationService,
  notificationQueueService,
)
const dailySummary = new DailySummaryService(
  notificationJobRepository,
  notificationService,
  notificationQueueService,
)

const now = new Date('2026-12-19T12:00:00.000Z')
let worker: Worker

interface InsertTaskInput {
  id: string
  userId: string
  projectId?: string | null
  assigneeId?: string | null
  title?: string
  description?: string | null
  status?: 'todo' | 'in_progress' | 'completed'
  dueAt?: Date | null
}

async function insertTask(input: InsertTaskInput): Promise<void> {
  await db.insert(schema.task).values({
    id: input.id,
    userId: input.userId,
    projectId: input.projectId ?? null,
    assigneeId: input.assigneeId ?? null,
    title: input.title ?? `任务 ${input.id}`,
    description: input.description ?? null,
    status: input.status ?? 'todo',
    dueAt: input.dueAt ?? null,
  })
}

async function allNotifications() {
  return db.select().from(schema.notification)
}

async function notificationsByTask(taskId: string) {
  return db.select().from(schema.notification).where(eq(schema.notification.taskId, taskId))
}

async function notificationsByUser(userId: string) {
  return db.select().from(schema.notification).where(eq(schema.notification.userId, userId))
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
  await redis.ping()
  await clearRedisPrefix(redis, 'bull:')
  worker = new Worker(NOTIFICATION_QUEUE, async (job) => notificationProcessor.process(job), {
    connection: parseBullConnection(redisUrl),
    concurrency: 1,
  })
  await worker.waitUntilReady()
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "task_attachment", "notification", "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
})

afterAll(async () => {
  await worker.close()
  await notificationQueue.close()
  await clearRedisPrefix(redis, 'bull:')
  await closeRedisClient(redis)
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('定时任务端到端', () => {
  it('到期扫描端到端生成通知且重复扫描去重', async () => {
    await insertTask({
      id: 't1',
      userId: 'u1',
      title: '快到期',
      dueAt: new Date('2026-12-19T12:30:00.000Z'),
    })
    await insertTask({
      id: 't2',
      userId: 'u2',
      assigneeId: 'u3',
      title: '已逾期',
      status: 'in_progress',
      dueAt: new Date('2026-12-19T10:00:00.000Z'),
    })
    await insertTask({
      id: 't3',
      userId: 'u1',
      title: '已完成',
      status: 'completed',
      dueAt: new Date('2026-12-19T12:30:00.000Z'),
    })

    const first = await dueTaskScan.run(now)
    expect(first).toEqual({ scanned: 2, enqueued: 3 })

    await vi.waitFor(
      async () => {
        expect(await allNotifications()).toHaveLength(3)
      },
      { timeout: 5000, interval: 20 },
    )

    const rows = await allNotifications()
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'u1',
          type: 'task_due_soon',
          taskId: 't1',
          dedupeKey: 'task_due_soon:t1:2026-12-19T12:30:00.000Z',
        }),
        expect.objectContaining({
          userId: 'u2',
          type: 'task_overdue',
          taskId: 't2',
          dedupeKey: 'task_overdue:t2:2026-12-19T10:00:00.000Z',
        }),
        expect.objectContaining({
          userId: 'u3',
          type: 'task_overdue',
          taskId: 't2',
          dedupeKey: 'task_overdue:t2:2026-12-19T10:00:00.000Z',
        }),
      ]),
    )
    expect(rows.filter((row) => row.taskId === 't3')).toEqual([])

    const second = await dueTaskScan.run(now)
    expect(second).toEqual({ scanned: 2, enqueued: 0 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(await allNotifications()).toHaveLength(3)
  })

  it('逾期补偿覆盖 24h 回看窗口并忽略窗口外任务', async () => {
    const within = new Date(now.getTime() - 23 * 3600 * 1000)
    const outside = new Date(now.getTime() - 25 * 3600 * 1000)
    await insertTask({ id: 't4', userId: 'u1', title: '回看窗口内', dueAt: within })
    await insertTask({ id: 't5', userId: 'u1', title: '回看窗口外', dueAt: outside })

    const result = await dueTaskScan.run(now)
    expect(result).toEqual({ scanned: 1, enqueued: 1 })

    await vi.waitFor(
      async () => {
        expect(await notificationsByTask('t4')).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )
    const [row] = await notificationsByTask('t4')
    expect(row).toMatchObject({
      userId: 'u1',
      type: 'task_overdue',
      dedupeKey: `task_overdue:t4:${within.toISOString()}`,
    })
    expect(await notificationsByTask('t5')).toEqual([])
  })

  it('负责人与归属人相同只生成一条提醒', async () => {
    await insertTask({
      id: 't6',
      userId: 'u2',
      assigneeId: 'u2',
      title: '同人任务',
      dueAt: new Date('2026-12-19T12:30:00.000Z'),
    })

    const result = await dueTaskScan.run(now)
    expect(result).toEqual({ scanned: 1, enqueued: 1 })

    await vi.waitFor(
      async () => {
        expect(await notificationsByTask('t6')).toHaveLength(1)
      },
      { timeout: 5000, interval: 20 },
    )
    const rows = await notificationsByTask('t6')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: 'u2', type: 'task_due_soon' })
  })

  it('每日摘要按用户聚合待办并在重复执行时保持幂等', async () => {
    await db.insert(schema.project).values({ id: 'p1', ownerId: 'u3', name: '项目一' })
    await insertTask({ id: 't-u1-todo', userId: 'u1', title: '待办' })
    await insertTask({
      id: 't-u1-overdue',
      userId: 'u1',
      title: '逾期中',
      status: 'in_progress',
      dueAt: new Date('2026-12-19T11:30:00.000Z'),
    })
    await insertTask({
      id: 't-u3-project',
      userId: 'u3',
      projectId: 'p1',
      assigneeId: 'u1',
      title: '项目任务',
    })

    const first = await dailySummary.run(now, '2026-12-19')
    expect(first).toEqual({ users: 2, enqueued: 2 })

    await vi.waitFor(
      async () => {
        const rows = await db
          .select()
          .from(schema.notification)
          .where(eq(schema.notification.type, 'daily_summary'))
        expect(rows).toHaveLength(2)
      },
      { timeout: 5000, interval: 20 },
    )

    const u1Rows = await notificationsByUser('u1')
    expect(u1Rows).toHaveLength(1)
    expect(u1Rows[0]).toMatchObject({
      type: 'daily_summary',
      taskId: null,
      dedupeKey: 'daily_summary:u1:2026-12-19',
      data: { date: '2026-12-19', summary: { todo: 2, inProgress: 1, overdue: 1 } },
    })
    const u3Rows = await notificationsByUser('u3')
    expect(u3Rows[0]).toMatchObject({
      type: 'daily_summary',
      taskId: null,
      dedupeKey: 'daily_summary:u3:2026-12-19',
      data: { date: '2026-12-19', summary: { todo: 1, inProgress: 0, overdue: 0 } },
    })
    expect(await notificationsByUser('u2')).toEqual([])

    const second = await dailySummary.run(now, '2026-12-19')
    expect(second).toEqual({ users: 2, enqueued: 0 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    const summaryRows = await db
      .select()
      .from(schema.notification)
      .where(eq(schema.notification.type, 'daily_summary'))
    expect(summaryRows).toHaveLength(2)
  })

  it('清理超过 7 天且未被任务描述引用的任务图片', async () => {
    const now = new Date('2026-12-19T12:00:00.000Z')
    const oldDate = new Date(now.getTime() - 8 * 86_400_000)
    const freshDate = new Date(now.getTime() - 6 * 86_400_000)
    await insertTask({
      id: 't-ref',
      userId: 'u1',
      description: '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
    })

    const deleted: string[] = []
    const storage = {
      isEnabled: () => true,
      listTaskImages: async () => [
        { key: 'task-images/u1/keep.png', lastModified: oldDate },
        { key: 'task-images/u1/orphan-old.jpg', lastModified: oldDate },
        { key: 'task-images/u1/orphan-fresh.png', lastModified: freshDate },
      ],
      deleteTaskImageObject: async (key: string) => {
        deleted.push(key)
        return true
      },
    } as unknown as StorageService
    const cleanup = new TaskImageCleanupService(new TaskImageCleanupRepository(db), storage)

    await expect(cleanup.run(now)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleted).toEqual(['task-images/u1/orphan-old.jpg'])
  })

  it('清理超过 24 小时且未被 task_attachment 引用的任务附件对象', async () => {
    const cleanupNow = new Date('2027-01-02T12:00:00.000Z')
    const oldDate = new Date(cleanupNow.getTime() - 25 * 3_600_000)
    const freshDate = new Date(cleanupNow.getTime() - 23 * 3_600_000)
    await insertTask({ id: 't-att', userId: 'u1' })
    await db.insert(schema.taskAttachment).values({
      taskId: 't-att',
      uploaderId: 'u1',
      objectKey: 'task-attachments/t-att/u1/keep.pdf',
      originalName: 'keep.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
    })

    const deleted: string[] = []
    const storage = {
      isAttachmentsEnabled: () => true,
      listTaskAttachmentObjects: async () => [
        { key: 'task-attachments/t-att/u1/keep.pdf', lastModified: oldDate },
        { key: 'task-attachments/t-att/u1/orphan-old.pdf', lastModified: oldDate },
        { key: 'task-attachments/t-att/u1/orphan-fresh.pdf', lastModified: freshDate },
      ],
      deleteTaskAttachmentObject: async (key: string) => {
        deleted.push(key)
        return true
      },
    } as unknown as StorageService
    const cleanup = new TaskAttachmentCleanupService(
      new TaskAttachmentCleanupRepository(db),
      storage,
    )

    await expect(cleanup.run(cleanupNow)).resolves.toEqual({ scanned: 3, deleted: 1 })
    expect(deleted).toEqual(['task-attachments/t-att/u1/orphan-old.pdf'])
  })

  it('调度器重复注册后队列中仅保留六个固定 id', async () => {
    const scheduleQueue = new Queue(SCHEDULE_QUEUE, {
      connection: parseBullConnection(redisUrl),
    })
    try {
      const scheduler = new JobSchedulerService(scheduleQueue)
      await scheduler.onApplicationBootstrap()
      await scheduler.onApplicationBootstrap()

      const schedulers = await scheduleQueue.getJobSchedulers()
      expect(schedulers).toHaveLength(6)
      expect(schedulers.map((item) => item.key).sort()).toEqual(
        [
          SCHEDULER_IDS.DueTaskScan,
          SCHEDULER_IDS.DailySummary,
          SCHEDULER_IDS.IdempotencyCleanup,
          SCHEDULER_IDS.OutboxRelay,
          SCHEDULER_IDS.TaskImageCleanup,
          SCHEDULER_IDS.TaskAttachmentCleanup,
        ].sort(),
      )
    } finally {
      await scheduleQueue.close()
    }
  })
})

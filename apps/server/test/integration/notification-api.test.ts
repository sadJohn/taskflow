import { fileURLToPath } from 'node:url'
import { HttpStatus } from '@nestjs/common'
import { createDatabase, schema } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { NotificationRepository } from '../../src/modules/notifications/notification.repository.js'
import { NotificationService } from '../../src/modules/notifications/notification.service.js'
import {
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('notification_api')
const { db, pool } = createDatabase(databaseUrl)
const repository = new NotificationRepository(db)
const service = new NotificationService(repository)

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "notification", "task", "user" RESTART IDENTITY CASCADE`)
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
  ])
  await db.insert(schema.notification).values([
    {
      id: 'n1',
      userId: 'u1',
      type: 'task_assigned',
      taskId: null,
      data: { title: '任务' },
      dedupeKey: 'k1',
      createdAt: new Date('2026-12-20T10:00:00.000Z'),
      readAt: null,
    },
    {
      id: 'n2',
      userId: 'u1',
      type: 'task_commented',
      taskId: null,
      data: { title: '任务' },
      dedupeKey: 'k2',
      createdAt: new Date('2026-12-20T11:00:00.000Z'),
      readAt: new Date('2026-12-20T11:30:00.000Z'),
    },
    {
      id: 'n3',
      userId: 'u1',
      type: 'task_due_soon',
      taskId: null,
      data: { title: '任务' },
      dedupeKey: 'k3',
      createdAt: new Date('2026-12-20T12:00:00.000Z'),
      readAt: null,
    },
    {
      id: 'n4',
      userId: 'u2',
      type: 'task_assigned',
      taskId: null,
      data: { title: '任务' },
      dedupeKey: 'k4',
      createdAt: new Date('2026-12-20T13:00:00.000Z'),
      readAt: null,
    },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('NotificationService 查询与已读', () => {
  it('按当前用户游标分页返回通知并按创建时间倒序；不返回他人通知', async () => {
    const first = await service.list('u1', {
      pageSize: 2,
      unreadOnly: false,
    })
    expect(first.items).toHaveLength(2)
    expect(first.items.map((item) => item.id)).toEqual(['n3', 'n2'])
    expect(first.items[0]?.readAt).toBeNull()
    expect(first.nextCursor).not.toBeNull()

    const second = await service.list('u1', {
      cursor: first.nextCursor ?? undefined,
      pageSize: 2,
      unreadOnly: false,
    })
    expect(second.items.map((item) => item.id)).toEqual(['n1'])
    expect(second.nextCursor).toBeNull()
  })

  it('同一 createdAt 的通知按 id 倒序并用游标稳定续页', async () => {
    const sameCreatedAt = new Date('2026-12-20T14:00:00.000Z')
    await db.insert(schema.notification).values([
      {
        id: 'n6',
        userId: 'u2',
        type: 'task_assigned',
        taskId: null,
        data: { title: '任务' },
        dedupeKey: 'k6',
        createdAt: sameCreatedAt,
        readAt: null,
      },
      {
        id: 'n5',
        userId: 'u2',
        type: 'task_assigned',
        taskId: null,
        data: { title: '任务' },
        dedupeKey: 'k5',
        createdAt: sameCreatedAt,
        readAt: null,
      },
    ])

    const first = await service.list('u2', { pageSize: 1, unreadOnly: false })
    expect(first.items.map((item) => item.id)).toEqual(['n6'])
    const second = await service.list('u2', {
      cursor: first.nextCursor ?? undefined,
      pageSize: 1,
      unreadOnly: false,
    })
    expect(second.items.map((item) => item.id)).toEqual(['n5'])
  })

  it('unreadOnly=true 仅返回当前用户未读通知', async () => {
    const result = await service.list('u1', {
      pageSize: 20,
      unreadOnly: true,
    })
    expect(result.items.map((item) => item.id)).toEqual(['n3', 'n1'])
    expect(result.items.every((item) => item.readAt === null)).toBe(true)
    expect(result.nextCursor).toBeNull()
  })

  it('非法游标按校验异常拒绝', async () => {
    await expect(
      service.list('u1', { cursor: 'bad*cursor', pageSize: 20, unreadOnly: false }),
    ).rejects.toMatchObject({
      code: ErrorCode.ValidationError,
      messageKey: MessageKey.ValidationError,
      status: HttpStatus.BAD_REQUEST,
    })
  })

  it('unreadCount 只统计当前用户未读数', async () => {
    await expect(service.unreadCount('u1')).resolves.toEqual({ count: 2 })
    await expect(service.unreadCount('u2')).resolves.toEqual({ count: 1 })
  })

  it('markRead 将本人未读标记为已读且幂等；重复调用保留原 readAt', async () => {
    const first = await service.markRead('u1', 'n1')
    expect(first.readAt).not.toBeNull()
    const second = await service.markRead('u1', 'n1')
    expect(second.readAt).toBe(first.readAt)
  })

  it('并发标记同一未读通知为已读时两次返回相同 readAt', async () => {
    const [first, second] = await Promise.all([
      service.markRead('u1', 'n1'),
      service.markRead('u1', 'n1'),
    ])
    expect(first.readAt).not.toBeNull()
    expect(second.readAt).toBe(first.readAt)
    const rows = await db.select().from(schema.notification).where(eq(schema.notification.id, 'n1'))
    expect(rows[0]?.readAt?.toISOString()).toBe(first.readAt)
  })

  it('markRead 对他人通知或不存在通知抛 404 业务异常且不修改数据', async () => {
    await expect(service.markRead('u2', 'n1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.NotificationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    const row = await db.select().from(schema.notification).where(eq(schema.notification.id, 'n1'))
    expect(row[0]?.readAt).toBeNull()
  })

  it('markAllRead 只更新当前用户未读通知并返回更新数量', async () => {
    await expect(service.markAllRead('u1')).resolves.toEqual({ updated: 2 })
    const u1Rows = await db
      .select()
      .from(schema.notification)
      .where(eq(schema.notification.userId, 'u1'))
    expect(u1Rows.every((row) => row.readAt !== null)).toBe(true)
    const u2Row = await db
      .select()
      .from(schema.notification)
      .where(eq(schema.notification.userId, 'u2'))
    expect(u2Row[0]?.readAt).toBeNull()
  })
})

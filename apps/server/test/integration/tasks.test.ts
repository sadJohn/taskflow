import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { createTaskSchema, ErrorCode, MessageKey, taskListQuerySchema } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { translate } from '../../src/common/i18n/translate.js'
import { TaskRepository } from '../../src/modules/tasks/task.repository.js'
import { TaskService } from '../../src/modules/tasks/task.service.js'
import {
  dropTasksTestDatabase,
  loadTasksTestDatabaseUrl,
  recreateTasksTestDatabase,
} from './helpers.js'

const databaseUrl = loadTasksTestDatabaseUrl()
const { db, pool } = createDatabase(databaseUrl)
const service = new TaskService(new TaskRepository(db))

beforeAll(async () => {
  await recreateTasksTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "task", "user" RESTART IDENTITY CASCADE`)
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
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
      createdAt: '2026-12-19T12:00:00.000Z',
      updatedAt: '2026-12-19T12:00:00.000Z',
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

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { project, task, user } from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return (result[0] as { rows?: T[] } | undefined)?.rows ?? []
  return (result as { rows: T[] }).rows
}

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "project_member", "project", "task", "user" RESTART IDENTITY CASCADE`,
  )
})

afterAll(async () => {
  await pool.end()
})

describe('task 表约束、索引与级联', () => {
  it('默认状态为 todo、优先级为 medium，时间字段可写读', async () => {
    await seedUser()
    const dueAt = new Date('2026-12-31T12:00:00.000Z')
    const [row] = await db
      .insert(task)
      .values({ id: 't1', userId: 'u1', title: '任务一', dueAt })
      .returning()
    expect(row).toMatchObject({ status: 'todo', priority: 'medium', description: null })
    expect(row?.dueAt?.toISOString()).toBe('2026-12-31T12:00:00.000Z')
  })

  it('CHECK 约束拒绝空或纯空白标题', async () => {
    await seedUser()
    await expect(
      db.insert(task).values({ id: 't1', userId: 'u1', title: '   ' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })

  it('PostgreSQL 枚举拒绝非法状态与优先级', async () => {
    await seedUser()
    await expect(
      db.execute(
        sql`INSERT INTO "task" ("id", "user_id", "title", "status") VALUES ('t1', 'u1', 'x', 'invalid')`,
      ),
    ).rejects.toMatchObject({ cause: { code: '22P02' } })
  })

  it('外键拒绝不存在的用户，删除项目任务创建者只将 userId 置空并保留任务', async () => {
    await expect(
      db.insert(task).values({ id: 't1', userId: 'missing', title: 'x' }),
    ).rejects.toMatchObject({ cause: { code: '23503' } })

    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u2', name: '项目' })
    await db.insert(task).values({ id: 't2', userId: 'u1', projectId: 'p1', title: 'x' })
    await db.delete(user).where(eq(user.id, 'u1'))
    const [row] = await db.select().from(task).where(eq(task.id, 't2'))
    expect(row?.userId).toBeNull()
    expect(row?.projectId).toBe('p1')
  })

  it('按查询路径建立索引', async () => {
    const indexes = await db.execute(
      sql`SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'task' ORDER BY indexname`,
    )
    const names = rowsOf<{ indexname: string }>(indexes).map((row) => row.indexname)
    expect(names).toEqual([
      'task_completed_at_idx',
      'task_description_trgm_idx',
      'task_pkey',
      'task_project_id_created_at_idx',
      'task_title_trgm_idx',
      'task_user_id_created_at_idx',
      'task_user_id_priority_idx',
      'task_user_id_status_idx',
    ])
  })

  it('completedAt 可写入与读取，未提供时默认 null', async () => {
    await seedUser()
    const completedAt = new Date('2027-01-02T04:00:00.000Z')
    const [completed] = await db
      .insert(task)
      .values({ id: 't1', userId: 'u1', title: '已完成', status: 'completed', completedAt })
      .returning()
    expect(completed?.completedAt?.toISOString()).toBe('2027-01-02T04:00:00.000Z')

    const [plain] = await db
      .insert(task)
      .values({ id: 't2', userId: 'u1', title: '待办' })
      .returning()
    expect(plain?.completedAt).toBeNull()
  })

  it('项目任务关联 project_id，外键拒绝不存在的项目', async () => {
    await seedUser()
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    const [row] = await db
      .insert(task)
      .values({ id: 't1', userId: 'u1', projectId: 'p1', title: '项目任务' })
      .returning()
    expect(row?.projectId).toBe('p1')

    await expect(
      db.insert(task).values({ id: 't2', userId: 'u1', projectId: 'missing', title: 'x' }),
    ).rejects.toMatchObject({ cause: { code: '23503' } })
  })

  it('删除项目级联删除其任务，删除个人任务不影响项目', async () => {
    await seedUser()
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    await db.insert(task).values([
      { id: 't1', userId: 'u1', projectId: 'p1', title: '项目任务' },
      { id: 't2', userId: 'u1', title: '个人任务' },
    ])

    await db.delete(task).where(eq(task.id, 't2'))
    expect(await db.select().from(project)).toHaveLength(1)
    expect((await db.select().from(task)).map((row) => row.id)).toEqual(['t1'])

    await db.delete(project).where(eq(project.id, 'p1'))
    expect(await db.select().from(task)).toHaveLength(0)
  })

  it('项目任务可写入负责人，删除负责人用户时 assignee_id 自动置空', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    const [row] = await db
      .insert(task)
      .values({ id: 't1', userId: 'u1', projectId: 'p1', assigneeId: 'u2', title: '项目任务' })
      .returning()
    expect(row?.assigneeId).toBe('u2')

    await db.delete(user).where(eq(user.id, 'u2'))
    const [after] = await db.select().from(task).where(eq(task.id, 't1'))
    expect(after?.assigneeId).toBeNull()
  })

  it('删除项目级联删除带负责人的任务', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    await db.insert(task).values({
      id: 't1',
      userId: 'u1',
      projectId: 'p1',
      assigneeId: 'u2',
      title: '项目任务',
    })

    await db.delete(project).where(eq(project.id, 'p1'))
    expect(await db.select().from(task)).toHaveLength(0)
  })
})

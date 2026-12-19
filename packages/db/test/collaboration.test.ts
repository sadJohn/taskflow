import type { ActivityData } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { activity, comment, project, task, user } from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "activity", "comment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
  )
})

afterAll(async () => {
  await pool.end()
})

describe('comment 表约束与级联', () => {
  it('默认时间字段可读写，CHECK 约束拒绝空白内容', async () => {
    await seedUser('u1')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    const [row] = await db
      .insert(comment)
      .values({ id: 'c1', taskId: 't1', authorId: 'u1', content: '你好' })
      .returning()
    expect(row).toMatchObject({ taskId: 't1', authorId: 'u1', content: '你好' })
    expect(row?.createdAt).toBeInstanceOf(Date)
    expect(row?.updatedAt).toBeInstanceOf(Date)

    await expect(
      db.insert(comment).values({ id: 'c2', taskId: 't1', authorId: 'u1', content: '   ' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })

  it('删除任务级联删除其评论', async () => {
    await seedUser('u1')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    await db.insert(comment).values({ id: 'c1', taskId: 't1', authorId: 'u1', content: '你好' })

    await db.delete(task).where(eq(task.id, 't1'))
    expect(await db.select().from(comment)).toHaveLength(0)
  })

  it('删除用户级联删除其评论，不影响任务', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    await db.insert(comment).values({ id: 'c1', taskId: 't1', authorId: 'u2', content: '你好' })

    await db.delete(user).where(eq(user.id, 'u2'))
    expect(await db.select().from(comment)).toHaveLength(0)
    expect(await db.select().from(task)).toHaveLength(1)
  })
})

describe('activity 表约束与级联', () => {
  it('jsonb 数据可读写，默认时间为 Date', async () => {
    await seedUser('u1')
    const data: ActivityData = {
      taskId: 't1',
      title: '任务',
      changes: [{ field: 'title', from: '旧', to: '新' }],
    }
    const [row] = await db
      .insert(activity)
      .values({ id: 'a1', actorId: 'u1', type: 'task_updated', data })
      .returning()
    expect(row).toMatchObject({
      projectId: null,
      taskId: null,
      actorId: 'u1',
      type: 'task_updated',
      data,
    })
    expect(row?.createdAt).toBeInstanceOf(Date)
  })

  it('删除任务后 activity.taskId 置空且保留 data 中原任务信息', async () => {
    await seedUser('u1')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    await db.insert(task).values({ id: 't1', userId: 'u1', projectId: 'p1', title: '任务' })
    await db.insert(activity).values({
      id: 'a1',
      projectId: 'p1',
      taskId: 't1',
      actorId: 'u1',
      type: 'task_deleted',
      data: { taskId: 't1', title: '任务' },
    })

    await db.delete(task).where(eq(task.id, 't1'))
    const [row] = await db.select().from(activity).where(eq(activity.id, 'a1'))
    expect(row?.taskId).toBeNull()
    expect(row?.projectId).toBe('p1')
    expect(row?.data).toEqual({ taskId: 't1', title: '任务' })
  })

  it('删除项目级联删除其活动，包括 taskId 为 null 的记录', async () => {
    await seedUser('u1')
    await db.insert(project).values([
      { id: 'p1', ownerId: 'u1', name: '项目一' },
      { id: 'p2', ownerId: 'u1', name: '项目二' },
    ])
    await db.insert(activity).values([
      {
        id: 'a1',
        projectId: 'p1',
        taskId: null,
        actorId: 'u1',
        type: 'task_deleted',
        data: { taskId: 't-old', title: '已删除任务' },
      },
      {
        id: 'a2',
        projectId: 'p2',
        actorId: 'u1',
        type: 'task_created',
        data: { taskId: 't2', title: '项目二任务' },
      },
    ])

    await db.delete(project).where(eq(project.id, 'p1'))
    const rows = await db.select().from(activity)
    expect(rows.map((row) => row.id)).toEqual(['a2'])
  })

  it('删除操作者用户级联删除其活动', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(activity).values([
      {
        id: 'a1',
        actorId: 'u1',
        type: 'task_created',
        data: { taskId: 't1', title: '任务一' },
      },
      {
        id: 'a2',
        actorId: 'u2',
        type: 'task_created',
        data: { taskId: 't2', title: '任务二' },
      },
    ])

    await db.delete(user).where(eq(user.id, 'u1'))
    const rows = await db.select().from(activity)
    expect(rows.map((row) => row.id)).toEqual(['a2'])
  })
})

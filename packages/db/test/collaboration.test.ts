import type { ActivityData } from '@repo/shared'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { activity, comment, project, task, taskAttachment, user } from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "activity", "comment", "task_attachment", "task", "project_member", "project", "user" RESTART IDENTITY CASCADE`,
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

  it('删除评论作者只将其评论 authorId 置空，评论保留', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    await db.insert(comment).values({ id: 'c1', taskId: 't1', authorId: 'u2', content: '你好' })

    await db.delete(user).where(eq(user.id, 'u2'))
    const [row] = await db.select().from(comment).where(eq(comment.id, 'c1'))
    expect(row?.authorId).toBeNull()
    expect(row?.content).toBe('你好')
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

  it('删除操作者只将活动 actorId 置空，活动保留', async () => {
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
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.id === 'a1')?.actorId).toBeNull()
    expect(rows.find((row) => row.id === 'a2')?.actorId).toBe('u2')
  })
})

describe('task_attachment 表可空上传者', () => {
  it('删除上传者只将 uploaderId 置空，附件行保留', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    await db.insert(taskAttachment).values({
      id: 'ta1',
      taskId: 't1',
      uploaderId: 'u2',
      objectKey: 'task-attachments/t1/u2/a.pdf',
      originalName: 'a.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
    })

    await db.delete(user).where(eq(user.id, 'u2'))
    const [row] = await db.select().from(taskAttachment).where(eq(taskAttachment.id, 'ta1'))
    expect(row?.uploaderId).toBeNull()
    expect(row?.originalName).toBe('a.pdf')
    expect(await db.select().from(task)).toHaveLength(1)
  })

  it('删除任务仍级联删除其附件行', async () => {
    await seedUser('u1')
    await db.insert(task).values({ id: 't1', userId: 'u1', title: '任务' })
    await db.insert(taskAttachment).values({
      id: 'ta1',
      taskId: 't1',
      uploaderId: 'u1',
      objectKey: 'task-attachments/t1/u1/a.pdf',
      originalName: 'a.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
    })

    await db.delete(task).where(eq(task.id, 't1'))
    expect(await db.select().from(taskAttachment)).toHaveLength(0)
  })
})

describe('task 创建者可空化与个人任务 CHECK', () => {
  it('删除项目任务创建者只将 userId 置空，任务保留', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    await db.insert(task).values({ id: 't1', userId: 'u2', projectId: 'p1', title: '项目任务' })

    await db.delete(user).where(eq(user.id, 'u2'))
    const [row] = await db.select().from(task).where(eq(task.id, 't1'))
    expect(row?.userId).toBeNull()
    expect(row?.projectId).toBe('p1')
  })

  it('CHECK 拒绝既无项目也无创建者的个人任务', async () => {
    await expect(
      db.insert(task).values({ id: 't1', userId: null, projectId: null, title: '孤儿任务' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })

  it('项目任务允许创建者为空', async () => {
    await seedUser('u1')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '项目' })
    const [row] = await db
      .insert(task)
      .values({ id: 't1', userId: null, projectId: 'p1', title: '项目任务' })
      .returning()
    expect(row?.userId).toBeNull()
    expect(row?.projectId).toBe('p1')
  })
})

import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createDatabase } from '../src/client.js'
import { project, projectMember, user } from '../src/schema/index.js'
import { getTestDatabaseUrl } from './helpers/test-env.js'

const { db, pool } = createDatabase(getTestDatabaseUrl())

async function seedUser(id = 'u1') {
  await db.insert(user).values({ id, name: `User ${id}`, email: `${id}@example.com` })
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "project_member", "project", "user" RESTART IDENTITY CASCADE`)
})

afterAll(async () => {
  await pool.end()
})

describe('project / project_member 表约束与级联', () => {
  it('project 默认状态为 active，描述可为空', async () => {
    await seedUser()
    const [row] = await db
      .insert(project)
      .values({ id: 'p1', ownerId: 'u1', name: '协作项目' })
      .returning()
    expect(row).toMatchObject({ status: 'active', description: null, ownerId: 'u1' })
    expect(row?.createdAt).toBeInstanceOf(Date)
    expect(row?.updatedAt).toBeInstanceOf(Date)
  })

  it('CHECK 约束拒绝空或纯空白项目名称', async () => {
    await seedUser()
    await expect(
      db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '   ' }),
    ).rejects.toMatchObject({ cause: { code: '23514' } })
  })

  it('project_member 默认角色为 member，复合主键拒绝重复加入', async () => {
    await seedUser()
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '协作项目' })
    const [row] = await db
      .insert(projectMember)
      .values({ projectId: 'p1', userId: 'u1' })
      .returning()
    expect(row).toMatchObject({ role: 'member' })

    await expect(
      db.insert(projectMember).values({ projectId: 'p1', userId: 'u1' }),
    ).rejects.toMatchObject({ cause: { code: '23505' } })
  })

  it('删除 project 级联删除其 project_member 行', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '协作项目' })
    await db.insert(projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p1', userId: 'u2' },
    ])

    await db.delete(project).where(eq(project.id, 'p1'))
    expect(await db.select().from(projectMember)).toHaveLength(0)
  })

  it('删除用户级联删除其创建的项目及成员行', async () => {
    await seedUser('u1')
    await seedUser('u2')
    await db.insert(project).values({ id: 'p1', ownerId: 'u1', name: '协作项目' })
    await db.insert(projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p1', userId: 'u2' },
    ])

    await db.delete(user).where(eq(user.id, 'u1'))
    expect(await db.select().from(project)).toHaveLength(0)
    expect(await db.select().from(projectMember)).toHaveLength(0)
  })
})

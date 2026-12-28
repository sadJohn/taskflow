import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { ConfigService } from '../../src/config/config.service.js'
import type { TaskCacheService } from '../../src/modules/cache/task-cache.service.js'
import { MeRepository } from '../../src/modules/me/me.repository.js'
import { MeService } from '../../src/modules/me/me.service.js'
import type { StorageService } from '../../src/modules/storage/storage.service.js'
import {
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('me')
const { db, pool } = createDatabase(databaseUrl)
const repository = new MeRepository(db)
const storageFake = {
  toPublicUrl: (key: string | null) => (key ? `http://media.test/${key}` : null),
  tryDeleteObject: async () => undefined,
  createAvatarUploadUrl: async (userId: string) => ({
    uploadUrl: 'https://upload.test',
    objectKey: `avatars/${userId}/x.webp`,
    expiresIn: 300,
  }),
  verifyAvatarObject: async () => undefined,
} as unknown as StorageService
const taskCacheFake = {
  invalidateUsers: async () => undefined,
} as unknown as TaskCacheService
const service = new MeService(repository, storageFake, taskCacheFake, {
  get: () => [],
} as unknown as ConfigService)

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "user" CASCADE`)
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('MeService 资料查询与昵称修改', () => {
  it('有 credential 账号的用户 hasPassword 为 true，仅 github 账号为 false', async () => {
    await db.insert(schema.user).values([
      { id: 'u1', name: 'U1', email: 'u1@example.com', image: 'avatars/u1/a.webp' },
      { id: 'u2', name: 'U2', email: 'u2@example.com' },
    ])
    await db.insert(schema.account).values([
      { id: 'a1', accountId: 'u1', providerId: 'credential', userId: 'u1', password: 'hash' },
      { id: 'a2', accountId: 'gh-2', providerId: 'github', userId: 'u2' },
    ])
    await expect(service.getProfile('u1')).resolves.toMatchObject({
      name: 'U1',
      imageUrl: 'http://media.test/avatars/u1/a.webp',
      hasPassword: true,
    })
    await expect(service.getProfile('u2')).resolves.toMatchObject({
      imageUrl: null,
      hasPassword: false,
    })
  })

  it('updateProfile 写入数据库并按最新值返回', async () => {
    await db.insert(schema.user).values({
      id: 'u1',
      name: 'U1',
      email: 'u1@example.com',
    })
    await expect(service.updateProfile('u1', { name: 'Bob' })).resolves.toMatchObject({
      name: 'Bob',
    })
    const updated = await repository.findById('u1')
    expect(updated?.name).toBe('Bob')
  })

  it('用户不存在时 getProfile 抛 Unauthorized', async () => {
    await expect(service.getProfile('missing')).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('repository.updateImage 写入后 getProfile 返回新 imageUrl，清空后返回 null', async () => {
    await db.insert(schema.user).values({
      id: 'u1',
      name: 'U1',
      email: 'u1@example.com',
    })
    await expect(repository.updateImage('u1', 'avatars/u1/new.webp')).resolves.toBe(true)
    await expect(service.getProfile('u1')).resolves.toMatchObject({
      imageUrl: 'http://media.test/avatars/u1/new.webp',
    })
    await expect(repository.updateImage('u1', null)).resolves.toBe(true)
    await expect(service.getProfile('u1')).resolves.toMatchObject({ imageUrl: null })
  })
})

describe('MeRepository 注销账号级联', () => {
  it('deleteById 级联清理用户数据并保留其他用户数据', async () => {
    await db.insert(schema.user).values([
      { id: 'u1', name: 'U1', email: 'u1@example.com', image: 'avatars/u1/a.webp' },
      { id: 'u2', name: 'U2', email: 'u2@example.com' },
    ])
    await db.insert(schema.account).values({
      id: 'a1',
      accountId: 'u1',
      providerId: 'credential',
      userId: 'u1',
      password: 'hash',
    })
    await db.insert(schema.session).values({
      id: 's1',
      token: 'tok-1',
      userId: 'u1',
      expiresAt: new Date('2030-01-01T00:00:00.000Z'),
    })
    await db.insert(schema.project).values([
      { id: 'p1', ownerId: 'u1', name: 'U1 的项目' },
      { id: 'p2', ownerId: 'u2', name: 'U2 的项目' },
    ])
    await db.insert(schema.projectMember).values([
      { projectId: 'p1', userId: 'u1', role: 'owner' },
      { projectId: 'p2', userId: 'u2', role: 'owner' },
      { projectId: 'p2', userId: 'u1', role: 'member' },
    ])
    await db.insert(schema.task).values([
      { id: 't1', userId: 'u1', projectId: 'p1', title: 'U1 的任务' },
      { id: 't2', userId: 'u2', projectId: 'p2', assigneeId: 'u1', title: '分配给 U1 的任务' },
    ])
    await db.insert(schema.comment).values({
      id: 'c1',
      taskId: 't2',
      authorId: 'u1',
      content: '评论',
    })
    await db.insert(schema.activity).values({
      id: 'act1',
      projectId: 'p2',
      taskId: 't2',
      actorId: 'u1',
      type: 'task_created',
      data: { taskId: 't2', title: '分配给 U1 的任务' },
    })
    await db.insert(schema.notification).values({
      id: 'n1',
      userId: 'u1',
      type: 'task_assigned',
      taskId: 't2',
      data: { taskId: 't2', title: '分配给 U1 的任务' },
      dedupeKey: 'k1',
    })

    await expect(repository.listCoMemberIds('u1')).resolves.toEqual(['u2'])
    await expect(repository.deleteById('u1')).resolves.toBe(true)

    const [users, accounts, sessions, tasks, projects, comments, activities, notifications] =
      await Promise.all([
        db.select().from(schema.user),
        db.select().from(schema.account),
        db.select().from(schema.session),
        db.select().from(schema.task),
        db.select().from(schema.project),
        db.select().from(schema.comment),
        db.select().from(schema.activity),
        db.select().from(schema.notification),
      ])
    expect(users.map((row) => row.id)).toEqual(['u2'])
    expect(accounts).toEqual([])
    expect(sessions).toEqual([])
    expect(tasks.map((row) => row.id)).toEqual(['t2'])
    expect(tasks[0]?.assigneeId).toBeNull()
    expect(projects.map((row) => row.id)).toEqual(['p2'])
    expect(comments).toEqual([])
    expect(activities).toEqual([])
    expect(notifications).toEqual([])
  })

  it('重复注销同一用户返回 false 且不报错', async () => {
    await db.insert(schema.user).values({ id: 'u1', name: 'U1', email: 'u1@example.com' })
    await expect(repository.deleteById('u1')).resolves.toBe(true)
    await expect(repository.deleteById('u1')).resolves.toBe(false)
  })
})

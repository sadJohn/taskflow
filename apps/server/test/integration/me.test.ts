import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
const service = new MeService(repository, storageFake)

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

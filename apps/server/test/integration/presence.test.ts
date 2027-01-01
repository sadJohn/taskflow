import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import type { PresenceChange } from '@repo/shared'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Redis } from 'ioredis'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectMemberRepository } from '../../src/modules/projects/project-member.repository.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import type { RedisService } from '../../src/modules/redis/redis.service.js'
import { PresenceService } from '../../src/modules/sse/presence.service.js'
import { SseEvents } from '../../src/modules/sse/sse-events.js'
import {
  clearRedisPrefix,
  dropPresenceTestDatabase,
  loadPresenceTestDatabaseUrl,
  loadTestRedisUrl,
  recreatePresenceTestDatabase,
} from './helpers.js'

const databaseUrl = loadPresenceTestDatabaseUrl()
const { db, pool } = createDatabase(databaseUrl)
const repository = new ProjectMemberRepository(db)

beforeAll(async () => {
  await recreatePresenceTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(sql`TRUNCATE TABLE "project_member", "project", "user" RESTART IDENTITY CASCADE`)
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
    { id: 'u3', name: 'User 3', email: 'u3@example.com' },
  ])
  await db.insert(schema.project).values([
    { id: 'p1', ownerId: 'u1', name: '项目一' },
    { id: 'p2', ownerId: 'u1', name: '项目二' },
  ])
  await db.insert(schema.projectMember).values([
    { projectId: 'p1', userId: 'u1', role: 'owner' },
    { projectId: 'p1', userId: 'u2', role: 'member' },
    { projectId: 'p1', userId: 'u3', role: 'member' },
    { projectId: 'p2', userId: 'u1', role: 'owner' },
    { projectId: 'p2', userId: 'u2', role: 'member' },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropPresenceTestDatabase(databaseUrl)
})

describe('ProjectMemberRepository 在线状态观察者查询集成', () => {
  it('listCoMemberUserIds 单条查询返回所有共项目成员、去重并排除本人', async () => {
    expect(new Set(await repository.listCoMemberUserIds('u1'))).toEqual(new Set(['u2', 'u3']))
    expect(new Set(await repository.listCoMemberUserIds('u2'))).toEqual(new Set(['u1', 'u3']))
    expect(new Set(await repository.listCoMemberUserIds('u3'))).toEqual(new Set(['u1', 'u2']))
  })

  it('listCoMemberUserIds 用户未参与任何项目时返回空数组', async () => {
    expect(await repository.listCoMemberUserIds('u-missing')).toEqual([])
  })
})

describe('PresenceService 端到端服务层集成（真实 Redis + 真实数据库）', () => {
  // presence:* 前缀为本用例独占，复用 14 号测试 DB 并做前缀级清理
  const redis = new Redis(loadTestRedisUrl(14))
  const redisService = {
    enabled: true,
    isReady: true,
    getClient: () => redis,
  } as unknown as RedisService
  const sseEvents = new SseEvents()
  const publishPresence = vi.fn<(watchers: string[], change: PresenceChange) => void>()
  sseEvents.on('presence.publish', ({ watchers, change }) => publishPresence(watchers, change))

  beforeAll(async () => {
    await clearRedisPrefix(redis, 'presence:')
  })

  afterAll(async () => {
    await clearRedisPrefix(redis, 'presence:')
    await closeRedisClient(redis)
  })

  it('onConnect 写入 presence:u1 = 1，onDisconnect 后 key 删除；广播 watchers 为真实项目成员', async () => {
    const service = new PresenceService(redisService, repository, sseEvents)

    expect(await redis.get('presence:u1')).toBeNull()

    service.onConnect('u1')
    // onConnect 为同步入口 + 真实 Redis/DB 异步链路，轮询等待 key 写入与广播完成
    await vi.waitFor(() => {
      expect(publishPresence).toHaveBeenCalledTimes(1)
    })
    expect(await redis.get('presence:u1')).toBe('1')

    // 真实 ProjectMemberRepository：u1 属于 p1/p2，watchers 为其余成员 u2、u3
    const [watchers, change] = publishPresence.mock.calls[0] as [
      string[],
      { userId: string; online: boolean },
    ]
    expect(new Set(watchers)).toEqual(new Set(['u2', 'u3']))
    expect(change).toEqual({ userId: 'u1', online: true })

    service.onDisconnect('u1')
    await vi.waitFor(async () => {
      expect(await redis.get('presence:u1')).toBeNull()
    })
  })
})

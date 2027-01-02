import { describe, expect, it, vi } from 'vitest'
import { CacheService } from '../../../src/modules/cache/cache.service.js'
import { SingleflightService } from '../../../src/modules/cache/singleflight.service.js'
import {
  applyTtlJitter,
  TASK_DETAIL_CACHE_TTL_SECONDS,
  TASK_DETAIL_NEGATIVE_TTL_SECONDS,
  TASK_LIST_CACHE_TTL_SECONDS,
  TaskCacheService,
  taskCacheVersionKey,
  taskDetailCacheKey,
  taskListCacheKey,
} from '../../../src/modules/cache/task-cache.service.js'
import type { RedisService } from '../../../src/modules/redis/redis.service.js'

const baseQuery = {
  page: 1,
  pageSize: 20,
  sortBy: 'createdAt' as const,
  sortOrder: 'desc' as const,
}

describe('任务缓存 key 与 TTL 抖动', () => {
  it('版本键与详情键格式固定', () => {
    expect(taskCacheVersionKey('u1')).toBe('taskflow:taskver:u1')
    expect(taskDetailCacheKey('u1', 2, 't1')).toBe('taskflow:tasks:u:u1:v:2:detail:t1')
  })

  it('列表键区分所有查询条件且同条件稳定', () => {
    const key = taskListCacheKey('u1', 0, baseQuery)
    expect(key).toMatch(/^taskflow:tasks:u:u1:v:0:list:[0-9a-f]{16}$/)
    expect(taskListCacheKey('u1', 0, { ...baseQuery })).toBe(key)
    const variants = [
      { ...baseQuery, status: 'todo' as const },
      { ...baseQuery, priority: 'high' as const },
      { ...baseQuery, projectId: 'p1' },
      { ...baseQuery, q: '计划' },
      { ...baseQuery, dueFrom: '2026-12-28T00:00:00.000Z' },
      { ...baseQuery, dueTo: '2027-01-04T00:00:00.000Z' },
      { ...baseQuery, dueScope: 'overdue' as const },
      { ...baseQuery, dueScope: 'due_soon' as const, timezone: 'Asia/Shanghai' },
      { ...baseQuery, timezone: 'UTC' },
      { ...baseQuery, page: 2 },
      { ...baseQuery, pageSize: 10 },
      { ...baseQuery, sortBy: 'dueAt' as const },
      { ...baseQuery, sortOrder: 'asc' as const },
    ]
    for (const variant of variants) {
      expect(taskListCacheKey('u1', 0, variant)).not.toBe(key)
    }
    expect(taskListCacheKey('u2', 0, baseQuery)).not.toBe(key)
    expect(taskListCacheKey('u1', 1, baseQuery)).not.toBe(key)
  })

  it('applyTtlJitter 按 ±20% 计算且下限为 1', () => {
    expect(applyTtlJitter(30, () => 0)).toBe(24)
    expect(applyTtlJitter(30, () => 0.5)).toBe(30)
    expect(applyTtlJitter(30, () => 1)).toBe(36)
    expect(applyTtlJitter(1, () => 0)).toBe(1)
  })
})

describe('TaskCacheService', () => {
  it('缓存禁用时 readDetail / readList 直接回源且不访问缓存', async () => {
    const service = new TaskCacheService(
      new CacheService(
        { enabled: false, getClient: () => null } as unknown as RedisService,
        new SingleflightService(),
      ),
    )
    const loader = vi.fn().mockResolvedValue(null)
    await expect(service.readDetail('u1', 't1', loader)).resolves.toBeNull()
    const listLoader = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 })
    await expect(service.readList('u1', baseQuery, listLoader)).resolves.toMatchObject({ total: 0 })
    expect(loader).toHaveBeenCalledOnce()
    expect(listLoader).toHaveBeenCalledOnce()
  })

  it('readDetail 使用用户版本构造 key，null 结果使用短负缓存 TTL', async () => {
    const getOrSetJson = vi.fn().mockImplementation(async (_key, _ttl, loader) => loader())
    const fakeCache = {
      enabled: true,
      getString: vi.fn().mockResolvedValue('2'),
      getOrSetJson,
    } as unknown as CacheService
    const service = new TaskCacheService(fakeCache)
    const loader = vi.fn().mockResolvedValue(null)

    await service.readDetail('u1', 't1', loader)

    expect(fakeCache.getString).toHaveBeenCalledWith('taskflow:taskver:u1')
    const [key, ttl, passedLoader] = getOrSetJson.mock.calls[0] as [
      string,
      (value: unknown) => number,
      () => Promise<unknown>,
    ]
    expect(key).toBe('taskflow:tasks:u:u1:v:2:detail:t1')
    expect(passedLoader).toBe(loader)
    expect(ttl(null)).toBeGreaterThanOrEqual(4)
    expect(ttl(null)).toBeLessThanOrEqual(6)
    expect(ttl({ id: 't1' })).toBeGreaterThanOrEqual(
      Math.round(TASK_DETAIL_CACHE_TTL_SECONDS * 0.8),
    )
    expect(ttl({ id: 't1' })).toBeLessThanOrEqual(Math.ceil(TASK_DETAIL_CACHE_TTL_SECONDS * 1.2))
    expect(TASK_DETAIL_NEGATIVE_TTL_SECONDS).toBe(5)
  })

  it('readList 使用版本化 key 与列表 TTL', async () => {
    const getOrSetJson = vi.fn().mockImplementation(async (_key, ttl, loader) => {
      expect(typeof ttl).toBe('function')
      return loader()
    })
    const fakeCache = {
      enabled: true,
      getString: vi.fn().mockResolvedValue('0'),
      getOrSetJson,
    } as unknown as CacheService
    const service = new TaskCacheService(fakeCache)
    const loader = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 })

    await service.readList('u1', baseQuery, loader)

    const [key, ttlFn] = getOrSetJson.mock.calls[0] as [string, () => number]
    expect(key).toBe(taskListCacheKey('u1', 0, baseQuery))
    expect(ttlFn()).toBeGreaterThanOrEqual(Math.round(TASK_LIST_CACHE_TTL_SECONDS * 0.8))
    expect(ttlFn()).toBeLessThanOrEqual(Math.ceil(TASK_LIST_CACHE_TTL_SECONDS * 1.2))
    expect(loader).toHaveBeenCalledOnce()
  })

  it('invalidateUsers 去重递增每个用户版本键；禁用时无操作', async () => {
    const increment = vi.fn().mockResolvedValue(1)
    const fakeCache = { enabled: true, increment } as unknown as CacheService
    await new TaskCacheService(fakeCache).invalidateUsers(['u1', 'u2', 'u1'])
    expect(increment.mock.calls.map(([key]) => key).sort()).toEqual([
      'taskflow:taskver:u1',
      'taskflow:taskver:u2',
    ])

    const disabledIncrement = vi.fn()
    const disabledCache = {
      enabled: false,
      increment: disabledIncrement,
    } as unknown as CacheService
    await new TaskCacheService(disabledCache).invalidateUsers(['u1'])
    expect(disabledIncrement).not.toHaveBeenCalled()
  })
})

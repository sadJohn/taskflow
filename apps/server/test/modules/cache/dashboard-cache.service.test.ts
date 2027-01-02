import { describe, expect, it, vi } from 'vitest'
import type { CacheService } from '../../../src/modules/cache/cache.service.js'
import {
  DASHBOARD_CACHE_TTL_SECONDS,
  DashboardCacheService,
  dashboardCacheKey,
  dashboardCacheVersionKey,
} from '../../../src/modules/cache/dashboard-cache.service.js'

function setup(enabled = true) {
  const cache = {
    enabled,
    getString: vi.fn(),
    getOrSetJson: vi.fn(),
    increment: vi.fn(),
  }
  cache.getOrSetJson.mockImplementation(
    async (_key: string, _ttl: unknown, loader: () => Promise<unknown>) => loader(),
  )
  cache.increment.mockResolvedValue(1)
  const service = new DashboardCacheService(cache as unknown as CacheService)
  return { service, cache }
}

describe('仪表盘缓存 key 与 TTL', () => {
  it('版本键与各分区缓存键格式固定', () => {
    expect(dashboardCacheVersionKey('u1')).toBe('taskflow:dashboardver:u1')
    expect(dashboardCacheKey('u1', 2, 'summary', 'Asia/Shanghai')).toBe(
      'taskflow:dashboard:u:u1:v:2:summary:Asia/Shanghai',
    )
    expect(dashboardCacheKey('u1', 0, 'trends', 'Asia/Shanghai:7')).toBe(
      'taskflow:dashboard:u:u1:v:0:trends:Asia/Shanghai:7',
    )
    expect(dashboardCacheKey('u1', 0, 'projects', '')).toBe('taskflow:dashboard:u:u1:v:0:projects')
  })
})

describe('DashboardCacheService', () => {
  it('缓存禁用时直接执行 loader 且不访问缓存', async () => {
    const { service, cache } = setup(false)
    const loader = vi.fn().mockResolvedValue({ total: 1 })

    await expect(service.getOrSet('u1', 'projects', '', loader)).resolves.toEqual({ total: 1 })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(cache.getString).not.toHaveBeenCalled()
    expect(cache.getOrSetJson).not.toHaveBeenCalled()

    await service.invalidateUsers(['u1'])
    expect(cache.increment).not.toHaveBeenCalled()
  })

  it('缓存启用时使用当前用户版本键读写，并叠加 TTL 抖动', async () => {
    const { service, cache } = setup(true)
    cache.getString.mockResolvedValue('3')
    const loader = vi.fn().mockResolvedValue({ ok: true })

    await expect(service.getOrSet('u1', 'summary', 'Asia/Shanghai', loader)).resolves.toEqual({
      ok: true,
    })

    expect(cache.getString).toHaveBeenCalledWith('taskflow:dashboardver:u1')
    expect(cache.getOrSetJson).toHaveBeenCalledTimes(1)
    const [key, ttl] = cache.getOrSetJson.mock.calls[0] as [string, () => number, unknown]
    expect(key).toBe('taskflow:dashboard:u:u1:v:3:summary:Asia/Shanghai')
    expect(typeof ttl).toBe('function')
    const ttlValue = ttl()
    expect(ttlValue).toBeGreaterThanOrEqual(Math.round(DASHBOARD_CACHE_TTL_SECONDS * 0.8))
    expect(ttlValue).toBeLessThanOrEqual(Math.round(DASHBOARD_CACHE_TTL_SECONDS * 1.2))
  })

  it('invalidateUsers 去重后递增每个用户的仪表盘版本号', async () => {
    const { service, cache } = setup(true)

    await service.invalidateUsers(['u1', 'u1', 'u2'])

    expect(cache.increment).toHaveBeenCalledTimes(2)
    expect(cache.increment).toHaveBeenCalledWith('taskflow:dashboardver:u1')
    expect(cache.increment).toHaveBeenCalledWith('taskflow:dashboardver:u2')
  })
})

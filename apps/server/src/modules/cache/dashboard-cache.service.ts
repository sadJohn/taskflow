import { Injectable } from '@nestjs/common'
import type { DeepReadonly } from '@repo/shared'
import { CacheService } from './cache.service.js'
import { applyTtlJitter } from './task-cache.service.js'

export const DASHBOARD_CACHE_PREFIX = 'taskflow'
export const DASHBOARD_CACHE_VERSION_KEY_PREFIX = `${DASHBOARD_CACHE_PREFIX}:dashboardver`
export const DASHBOARD_CACHE_TTL_SECONDS = 30

export type DashboardCacheScope = 'summary' | 'trends' | 'projects' | 'upcoming'

export function dashboardCacheVersionKey(userId: string): string {
  return `${DASHBOARD_CACHE_VERSION_KEY_PREFIX}:${userId}`
}

export function dashboardCacheKey(
  userId: string,
  version: number,
  scope: DashboardCacheScope,
  suffix: string,
): string {
  const tail = suffix ? `:${suffix}` : ''
  return `${DASHBOARD_CACHE_PREFIX}:dashboard:u:${userId}:v:${version}:${scope}${tail}`
}

/**
 * 仪表盘短缓存：按用户维护版本号，任务/项目/成员变更时递增版本即可整体失效。
 */
@Injectable()
export class DashboardCacheService {
  constructor(private readonly cache: CacheService) {}

  private async getUserVersion(userId: string): Promise<number> {
    const raw = await this.cache.getString(dashboardCacheVersionKey(userId))
    if (raw === null) return 0
    const version = Number.parseInt(raw, 10)
    return Number.isSafeInteger(version) && version >= 0 ? version : 0
  }

  async getOrSet<T>(
    userId: string,
    scope: DashboardCacheScope,
    suffix: string,
    loader: () => Promise<T>,
  ): Promise<DeepReadonly<T>> {
    if (!this.cache.enabled) return loader() as DeepReadonly<T>
    const version = await this.getUserVersion(userId)
    return this.cache.getOrSetJson<T>(
      dashboardCacheKey(userId, version, scope, suffix),
      () => applyTtlJitter(DASHBOARD_CACHE_TTL_SECONDS),
      loader,
    )
  }

  async invalidateUsers(userIds: string[]): Promise<void> {
    if (!this.cache.enabled) return
    const unique = [...new Set(userIds)]
    // increment 内部已吞掉 Redis 错误，失败返回 null 不会抛出
    await Promise.all(unique.map((id) => this.cache.increment(dashboardCacheVersionKey(id))))
  }
}

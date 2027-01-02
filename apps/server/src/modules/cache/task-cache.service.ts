import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { DeepReadonly, Paginated, TaskDto, TaskListQuery } from '@repo/shared'
import { CacheService } from './cache.service.js'

export const TASK_CACHE_PREFIX = 'taskflow'
export const TASK_CACHE_VERSION_KEY_PREFIX = `${TASK_CACHE_PREFIX}:taskver`
export const TASK_LIST_CACHE_TTL_SECONDS = 30
export const TASK_DETAIL_CACHE_TTL_SECONDS = 60
export const TASK_DETAIL_NEGATIVE_TTL_SECONDS = 5
export const TASK_CACHE_TTL_JITTER_RATIO = 0.2

// 统一叠加 ±20% 抖动，避免同一批缓存集中过期造成雪崩；TTL 至少保留 1 秒
export function applyTtlJitter(ttlSeconds: number, random: () => number = Math.random): number {
  const factor = 1 + (random() * 2 - 1) * TASK_CACHE_TTL_JITTER_RATIO
  return Math.max(1, Math.round(ttlSeconds * factor))
}

export function taskCacheVersionKey(userId: string): string {
  return `${TASK_CACHE_VERSION_KEY_PREFIX}:${userId}`
}

export function taskDetailCacheKey(userId: string, version: number, taskId: string): string {
  return `${TASK_CACHE_PREFIX}:tasks:u:${userId}:v:${version}:detail:${taskId}`
}

export function taskListCacheKey(userId: string, version: number, query: TaskListQuery): string {
  // 固定字段顺序，保证相同查询条件稳定映射到同一缓存键
  const normalized = [
    query.status ?? null,
    query.priority ?? null,
    query.projectId ?? null,
    query.q ?? null,
    query.dueFrom ?? null,
    query.dueTo ?? null,
    query.dueScope ?? null,
    query.timezone ?? null,
    query.page,
    query.pageSize,
    query.sortBy,
    query.sortOrder,
  ]
  const hash = createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 16)
  return `${TASK_CACHE_PREFIX}:tasks:u:${userId}:v:${version}:list:${hash}`
}

@Injectable()
export class TaskCacheService {
  constructor(private readonly cache: CacheService) {}

  async getUserVersion(userId: string): Promise<number> {
    const raw = await this.cache.getString(taskCacheVersionKey(userId))
    if (raw === null) return 0
    const version = Number.parseInt(raw, 10)
    return Number.isSafeInteger(version) && version >= 0 ? version : 0
  }

  async readDetail(
    userId: string,
    taskId: string,
    loader: () => Promise<TaskDto | null>,
  ): Promise<DeepReadonly<TaskDto> | null> {
    if (!this.cache.enabled) return loader()
    const version = await this.getUserVersion(userId)
    return this.cache.getOrSetJson<TaskDto | null>(
      taskDetailCacheKey(userId, version, taskId),
      (value) =>
        applyTtlJitter(
          value === null ? TASK_DETAIL_NEGATIVE_TTL_SECONDS : TASK_DETAIL_CACHE_TTL_SECONDS,
        ),
      loader,
    )
  }

  async readList(
    userId: string,
    query: TaskListQuery,
    loader: () => Promise<Paginated<TaskDto>>,
  ): Promise<DeepReadonly<Paginated<TaskDto>>> {
    if (!this.cache.enabled) return loader()
    const version = await this.getUserVersion(userId)
    return this.cache.getOrSetJson(
      taskListCacheKey(userId, version, query),
      () => applyTtlJitter(TASK_LIST_CACHE_TTL_SECONDS),
      loader,
    )
  }

  async invalidateUsers(userIds: string[]): Promise<void> {
    if (!this.cache.enabled) return
    const unique = [...new Set(userIds)]
    // increment 内部已吞掉 Redis 错误，失败返回 null 不会抛出
    await Promise.all(unique.map((id) => this.cache.increment(taskCacheVersionKey(id))))
  }
}

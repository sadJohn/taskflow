import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { Redis } from 'ioredis'
import { ProjectMemberRepository } from '../projects/project-member.repository.js'
import { RedisService } from '../redis/redis.service.js'
import { SseEvents } from './sse-events.js'

export const PRESENCE_KEY_PREFIX = 'presence:'
export const PRESENCE_TTL_SECONDS = 60

/**
 * Redis 计数在线状态：INCR/DECR 维护每用户在线连接计数，TTL 60 秒靠心跳续期。
 * 变更发生时按项目成员关系计算 watchers，经 `presence.publish` 交由 SsePubSubService
 * 完成本地直投与跨实例扇出。所有 Redis/DB 调用均尽力而为：失败只记录 warn，不向调用方抛错。
 */
@Injectable()
export class PresenceService implements OnModuleDestroy, OnModuleInit {
  private readonly logger = new Logger(PresenceService.name)
  private unsubscribeLifecycle: Array<() => void> = []

  constructor(
    private readonly redisService: RedisService,
    private readonly projectMemberRepository: ProjectMemberRepository,
    private readonly sseEvents: SseEvents,
  ) {}

  onConnect(userId: string): void {
    void this.handleConnect(userId).catch((error) => this.logWarn('presence onConnect 失败', error))
  }

  onHeartbeat(userId: string): void {
    void this.handleHeartbeat(userId).catch((error) =>
      this.logWarn('presence onHeartbeat 失败', error),
    )
  }

  onDisconnect(userId: string): void {
    void this.handleDisconnect(userId).catch((error) =>
      this.logWarn('presence onDisconnect 失败', error),
    )
  }

  async listOnline(userIds: string[]): Promise<string[]> {
    if (userIds.length === 0) return []
    const client = this.getClient()
    if (!client) return []
    try {
      const values = await client.mget(...userIds.map((userId) => this.key(userId)))
      const online: string[] = []
      for (const [index, userId] of userIds.entries()) {
        if (values[index] !== null) online.push(userId)
      }
      return online
    } catch (error) {
      this.logWarn('presence listOnline 失败', error)
      return []
    }
  }

  onModuleInit(): void {
    // 订阅 SSE 注册表广播的生命周期事件，维护 Redis 在线计数
    this.unsubscribeLifecycle = [
      this.sseEvents.on('sse.connected', ({ userId }) => this.onConnect(userId)),
      this.sseEvents.on('sse.heartbeat', ({ userId }) => this.onHeartbeat(userId)),
      this.sseEvents.on('sse.disconnected', ({ userId }) => this.onDisconnect(userId)),
    ]
  }

  onModuleDestroy(): void {
    for (const unsubscribe of this.unsubscribeLifecycle) {
      unsubscribe()
    }
    this.unsubscribeLifecycle = []
  }

  private async handleConnect(userId: string): Promise<void> {
    const client = this.getClient()
    if (!client) return
    const key = this.key(userId)
    const count = await client.incr(key)
    await client.expire(key, PRESENCE_TTL_SECONDS)
    if (count === 1) {
      await this.publishChange(userId, true)
    }
  }

  private async handleHeartbeat(userId: string): Promise<void> {
    const client = this.getClient()
    if (!client) return
    const key = this.key(userId)
    const refreshed = await client.expire(key, PRESENCE_TTL_SECONDS)
    // EXPIRE 返回 0 说明键不存在（Redis 重启丢键或建连时 INCR 失败）：自愈重建计数，
    // INCR === 1 表示该用户当前仅此路径恢复在线，按现有语义补发上线广播
    if (refreshed === 0) {
      const count = await client.incr(key)
      await client.expire(key, PRESENCE_TTL_SECONDS)
      if (count === 1) {
        await this.publishChange(userId, true)
      }
    }
  }

  private async handleDisconnect(userId: string): Promise<void> {
    const client = this.getClient()
    if (!client) return
    const key = this.key(userId)
    const count = await client.decr(key)
    if (count <= 0) {
      await client.del(key)
      await this.publishChange(userId, false)
    }
  }

  private async publishChange(userId: string, online: boolean): Promise<void> {
    try {
      const watchers = await this.projectMemberRepository.listCoMemberUserIds(userId)
      if (watchers.length === 0) return
      this.sseEvents.emit('presence.publish', { watchers, change: { userId, online } })
    } catch (error) {
      this.logWarn('presence 变更广播失败', error)
    }
  }

  private getClient(): Redis | null {
    return this.redisService.getClient()
  }

  private key(userId: string): string {
    return `${PRESENCE_KEY_PREFIX}${userId}`
  }

  private logWarn(message: string, error: unknown): void {
    this.logger.warn({ err: error instanceof Error ? error : new Error(String(error)) }, message)
  }
}

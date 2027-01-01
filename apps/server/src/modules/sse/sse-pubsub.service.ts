import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { notificationDtoSchema, presenceChangeSchema } from '@repo/shared'
import { Redis } from 'ioredis'
import { uuidv7 } from 'uuidv7'
import { ConfigService } from '../../config/config.service.js'
import { closeRedisClient } from '../redis/redis.client.js'
import { RedisService } from '../redis/redis.service.js'
import type { SseEventMap } from './sse-events.js'
import { SseEvents } from './sse-events.js'

export const PRESENCE_CHANNEL = 'presence:changes'
export const NOTIFICATION_CHANNEL = 'notification:events'
const REALTIME_CHANNELS = [PRESENCE_CHANNEL, NOTIFICATION_CHANNEL]

type SseChannel = typeof PRESENCE_CHANNEL | typeof NOTIFICATION_CHANNEL

interface PubSubMessage {
  instanceId: string
  payload: unknown
}

/**
 * 实时广播统一扇出层：一条 Redis subscriber 连接同时订阅 presence 与 notification 频道。
 * 总线上 `*.publish` 表示一次广播请求：先经 `*.deliver` 本地直投，再 publish 到其他实例；
 * subscriber 收到其他实例消息后只 emit `*.deliver`，携带本进程 instanceId 的回声静默跳过。
 * Redis 不可用时仅保留本地直投，不向调用方抛错。
 */
@Injectable()
export class SsePubSubService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SsePubSubService.name)
  private readonly instanceId = uuidv7()
  private subscriber: Redis | null = null
  private unsubscribeBus: Array<() => void> = []

  constructor(
    private readonly redisService: RedisService,
    private readonly config: ConfigService,
    private readonly sseEvents: SseEvents,
  ) {}

  onModuleInit(): void {
    this.unsubscribeBus = [
      this.sseEvents.on('presence.publish', (payload) =>
        this.broadcast(PRESENCE_CHANNEL, payload, 'presence.deliver'),
      ),
      this.sseEvents.on('notification.publish', (payload) =>
        this.broadcast(NOTIFICATION_CHANNEL, payload, 'notification.deliver'),
      ),
    ]

    if (!this.redisService.enabled) return
    const url = this.config.get('REDIS_URL')
    if (!url) return
    try {
      // pub/sub 不能复用主连接（订阅模式下无法执行普通命令），需独立连接；
      // 两条频道共用这一条 subscriber，避免每加一种实时事件就新增常驻连接
      const subscriber = new Redis(url)
      subscriber.on('error', (error) => this.logWarn('sse subscriber 连接异常', error))
      subscriber.on('message', (channel, raw) => this.handleMessage(channel, raw))
      void subscriber
        .subscribe(...REALTIME_CHANNELS)
        .catch((error) => this.logWarn('sse 频道订阅失败', error))
      this.subscriber = subscriber
    } catch (error) {
      this.logWarn('sse subscriber 初始化失败', error)
    }
  }

  async onModuleDestroy(): Promise<void> {
    for (const unsubscribe of this.unsubscribeBus) unsubscribe()
    this.unsubscribeBus = []
    const subscriber = this.subscriber
    this.subscriber = null
    await closeRedisClient(subscriber)
  }

  private broadcast<
    K extends 'presence.publish' | 'notification.publish',
    D extends 'presence.deliver' | 'notification.deliver',
  >(channel: SseChannel, payload: SseEventMap[K], deliverEvent: D): void {
    // 本地直投同步执行，保证即使 Redis 不可用也不影响本实例已连接用户
    this.sseEvents.emit(deliverEvent, payload as SseEventMap[D])
    const client = this.redisService.getClient()
    if (!client) return
    void client
      .publish(
        channel,
        JSON.stringify({ instanceId: this.instanceId, payload } satisfies PubSubMessage),
      )
      .catch((error) => this.logWarn('sse pub/sub 发布失败', error))
  }

  private handleMessage(channel: string, raw: string): void {
    if (!REALTIME_CHANNELS.includes(channel)) return
    let parsed: unknown
    try {
      parsed = JSON.parse(raw) as unknown
    } catch (error) {
      this.logWarn('sse 消息解析失败', error)
      return
    }
    const message = parsed as Partial<PubSubMessage> | null
    if (typeof message?.instanceId !== 'string') {
      this.logger.warn({ channel }, 'sse 消息格式非法，忽略')
      return
    }
    // 本实例自己发布的消息本地已直投，静默跳过避免同一帧投递两次（预期路径，不 warn）
    if (message.instanceId === this.instanceId) return

    switch (channel) {
      case PRESENCE_CHANNEL: {
        const payload = message.payload as Partial<SseEventMap['presence.deliver']> | null
        const change = presenceChangeSchema.safeParse(payload?.change)
        if (
          !payload ||
          !Array.isArray(payload.watchers) ||
          payload.watchers.length === 0 ||
          !payload.watchers.every((item): item is string => typeof item === 'string') ||
          !change.success
        ) {
          this.logger.warn({ channel }, 'presence 消息格式非法，忽略')
          return
        }
        this.sseEvents.emit('presence.deliver', {
          watchers: payload.watchers,
          change: change.data,
        })
        return
      }
      case NOTIFICATION_CHANNEL: {
        const payload = message.payload as Partial<SseEventMap['notification.deliver']> | null
        const notification = notificationDtoSchema.safeParse(payload?.notification)
        if (typeof payload?.userId !== 'string' || !notification.success) {
          this.logger.warn({ channel }, 'notification 消息格式非法，忽略')
          return
        }
        this.sseEvents.emit('notification.deliver', {
          userId: payload.userId,
          notification: notification.data,
        })
        return
      }
    }
  }

  private logWarn(message: string, error: unknown): void {
    this.logger.warn({ err: error instanceof Error ? error : new Error(String(error)) }, message)
  }
}

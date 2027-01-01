import { EventEmitter } from 'node:events'
import { Injectable } from '@nestjs/common'
import type { NotificationDto, PresenceChange } from '@repo/shared'

/**
 * sse 模块进程内事件契约。
 * 所有实时链路都只依赖本总线，消除服务间双向 DI 环（forwardRef）：
 *  - 注册表 emit `sse.*` 生命周期事件，PresenceService 订阅后维护 Redis 计数；
 *  - 业务侧 emit `*.publish` 请求广播，SsePubSubService 订阅后本地直投并经 Redis pub/sub 扇出；
 *  - SsePubSubService emit `*.deliver` 表示本实例投递，注册表订阅后写 SSE 帧。
 */
export interface SseEventMap {
  'sse.connected': { userId: string }
  'sse.heartbeat': { userId: string }
  'sse.disconnected': { userId: string }
  'presence.publish': { watchers: string[]; change: PresenceChange }
  'notification.publish': { userId: string; notification: NotificationDto }
  'presence.deliver': { watchers: string[]; change: PresenceChange }
  'notification.deliver': { userId: string; notification: NotificationDto }
}

type SseEventHandler<T> = (payload: T) => void

/** 同步进程内事件总线：emit 即时调用订阅者，订阅返回退订函数。 */
@Injectable()
export class SseEvents {
  private readonly emitter = new EventEmitter()

  constructor() {
    // 总线是模块内单例，监听者数量有限且生命周期由订阅方管理，关闭默认告警阈值
    this.emitter.setMaxListeners(0)
  }

  on<K extends keyof SseEventMap>(event: K, handler: SseEventHandler<SseEventMap[K]>): () => void {
    this.emitter.on(event, handler)
    return () => {
      this.emitter.off(event, handler)
    }
  }

  emit<K extends keyof SseEventMap>(event: K, payload: SseEventMap[K]): void {
    this.emitter.emit(event, payload)
  }
}

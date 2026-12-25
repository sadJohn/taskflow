import { Logger } from '@nestjs/common'
import { Redis } from 'ioredis'

export const REDIS_CONNECT_TIMEOUT_MS = 1000

const logger = new Logger('RedisClient')

export function createRedisClient(url: string): Redis {
  // 缓存客户端不允许离线队列堆积：Redis 不可用时命令快速失败，由缓存层降级回源
  const client = new Redis(url, {
    connectTimeout: REDIS_CONNECT_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  })

  // 连接失败属预期降级场景，必须监听 error 事件避免未处理错误导致进程崩溃
  client.on('error', (error) => {
    logger.warn(
      { err: error instanceof Error ? error : new Error(String(error)) },
      'Redis 连接异常',
    )
  })

  return client
}

export async function closeRedisClient(client: Redis | null): Promise<void> {
  if (!client) return

  if (client.status === 'ready') {
    try {
      await client.quit()
      return
    } catch (error) {
      logger.warn(
        { err: error instanceof Error ? error : new Error(String(error)) },
        'Redis 优雅关闭失败，强制断开',
      )
    }
  }

  client.disconnect()
}

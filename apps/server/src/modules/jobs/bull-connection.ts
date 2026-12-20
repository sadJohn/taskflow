import type { ConnectionOptions } from 'bullmq'

const DEFAULT_REDIS_PORT = 6379
const PRODUCER_CONNECT_TIMEOUT_MS = 1000

/**
 * 将 REDIS_URL 解析为 BullMQ 连接参数。
 * 与 P4 缓存客户端（快速失败：maxRetriesPerRequest: 1、enableOfflineQueue: false）相反，
 * BullMQ Worker 依赖阻塞命令与断线重连，必须固定 maxRetriesPerRequest: null，
 * 并由 BullModule 为每个 Queue / Worker 创建独立连接，禁止复用缓存客户端。
 */
export function parseBullConnection(url: string): ConnectionOptions {
  const parsed = new URL(url)
  if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
    throw new Error(`REDIS_URL 仅支持 redis:// 或 rediss:// 协议: ${url}`)
  }

  const rawDb = parsed.pathname.replace(/^\//, '')
  const db = rawDb ? Number(rawDb) : 0
  if (!Number.isInteger(db) || db < 0) {
    throw new Error(`REDIS_URL 的 DB 索引非法: ${rawDb}`)
  }

  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : DEFAULT_REDIS_PORT,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db,
    ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  }
}

/**
 * 生产者（Queue）专用快速失败配置。
 * Worker 依赖阻塞命令与无限重连，必须固定 maxRetriesPerRequest: null；
 * 但业务请求触发的入队不能被 Redis 不可用挂起，因此生产者连接禁用离线队列并快速失败。
 */
export function parseBullProducerConnection(url: string): ConnectionOptions {
  return {
    ...parseBullConnection(url),
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: PRODUCER_CONNECT_TIMEOUT_MS,
  }
}

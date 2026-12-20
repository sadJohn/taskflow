import { describe, expect, it } from 'vitest'
import {
  parseBullConnection,
  parseBullProducerConnection,
} from '../../../src/modules/jobs/bull-connection.js'

describe('parseBullConnection', () => {
  it('解析 redis URL 并强制 maxRetriesPerRequest 为 null（与缓存客户端快速失败配置相反）', () => {
    expect(parseBullConnection('redis://user:pass@localhost:6380/2')).toEqual({
      host: 'localhost',
      port: 6380,
      username: 'user',
      password: 'pass',
      db: 2,
      maxRetriesPerRequest: null,
    })
  })

  it('缺省端口 / DB 与 rediss 协议', () => {
    expect(parseBullConnection('redis://localhost')).toEqual({
      host: 'localhost',
      port: 6379,
      username: undefined,
      password: undefined,
      db: 0,
      maxRetriesPerRequest: null,
    })
    expect(parseBullConnection('rediss://redis.example.com/1')).toMatchObject({
      host: 'redis.example.com',
      port: 6379,
      db: 1,
      tls: {},
      maxRetriesPerRequest: null,
    })
  })
})

describe('parseBullProducerConnection', () => {
  it('生产者连接快速失败：禁用离线队列并限制重试次数与连接超时', () => {
    expect(parseBullProducerConnection('redis://user:pass@localhost:6380/2')).toEqual({
      host: 'localhost',
      port: 6380,
      username: 'user',
      password: 'pass',
      db: 2,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1000,
    })
  })

  it('保留 rediss TLS 配置', () => {
    expect(parseBullProducerConnection('rediss://redis.example.com/1')).toMatchObject({
      host: 'redis.example.com',
      tls: {},
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    })
  })
})

import { Queue, UnrecoverableError, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseBullConnection } from '../../src/modules/jobs/bull-connection.js'
import { closeRedisClient } from '../../src/modules/redis/redis.client.js'
import { clearRedisPrefix, loadTestRedisUrl } from './helpers.js'

const QUEUE_NAME = 'taskflow-jobs-test'
const redisUrl = loadTestRedisUrl(12)
const connection = parseBullConnection(redisUrl)
const redis = new Redis(redisUrl)
const queue = new Queue(QUEUE_NAME, { connection })
let worker: Worker | null = null

async function startWorker(
  processor: (job: { data: { failTimes?: number } }) => Promise<void>,
): Promise<Worker> {
  worker = new Worker(QUEUE_NAME, processor, {
    connection: parseBullConnection(redisUrl),
    concurrency: 1,
  })
  await worker.waitUntilReady()
  return worker
}

async function waitJobState(jobId: string, state: string): Promise<void> {
  await vi.waitFor(
    async () => {
      const job = await queue.getJob(jobId)
      expect(job).toBeDefined()
      expect(await job?.getState()).toBe(state)
    },
    { timeout: 5000, interval: 20 },
  )
}

beforeAll(async () => {
  await redis.ping()
})

beforeEach(async () => {
  await clearRedisPrefix(redis, `bull:${QUEUE_NAME}:`)
})

afterEach(async () => {
  await worker?.close()
  worker = null
})

afterAll(async () => {
  await queue.close()
  await clearRedisPrefix(redis, `bull:${QUEUE_NAME}:`)
  await closeRedisClient(redis)
})

describe('BullMQ 真实队列行为', () => {
  it('入队后由 Worker 执行并进入 completed', async () => {
    const received: string[] = []
    const w = await startWorker(async (job) => {
      received.push(String((job.data as { value?: string }).value))
    })

    const job = await queue.add('echo', { value: 'hello' })
    await waitJobState(String(job.id), 'completed')
    expect(received).toEqual(['hello'])
    expect(w.isRunning()).toBe(true)
  })

  it('瞬态失败按重试次数重试直至成功', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      if (calls === 1) throw new Error('temporary failure')
    })

    const job = await queue.add('flaky', {}, { attempts: 3, backoff: { type: 'fixed', delay: 20 } })
    await waitJobState(String(job.id), 'completed')
    expect(calls).toBe(2)
  })

  it('UnrecoverableError 不重试并保留失败原因供排查', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      throw new UnrecoverableError('invalid payload')
    })

    const job = await queue.add('bad', {}, { attempts: 3, backoff: { type: 'fixed', delay: 10 } })
    await waitJobState(String(job.id), 'failed')
    expect(calls).toBe(1)
    const failed = await queue.getFailed(0, 10)
    expect(failed.map((item) => item.id)).toContain(String(job.id))
    expect(failed.find((item) => item.id === String(job.id))?.failedReason).toContain(
      'invalid payload',
    )
  })

  it('重试耗尽后进入 failed 且不再继续执行', async () => {
    let calls = 0
    await startWorker(async () => {
      calls += 1
      throw new Error('always fails')
    })

    const job = await queue.add(
      'exhausted',
      {},
      { attempts: 2, backoff: { type: 'fixed', delay: 10 } },
    )
    await waitJobState(String(job.id), 'failed')
    expect(calls).toBe(2)
    const failed = await queue.getFailed(0, 10)
    expect(failed.find((item) => item.id === String(job.id))?.failedReason).toContain(
      'always fails',
    )
  })

  it('Worker 优雅关闭后不再处理新任务', async () => {
    let calls = 0
    const w = await startWorker(async () => {
      calls += 1
    })
    await w.close()
    worker = null
    expect(w.isRunning()).toBe(false)

    await queue.add('after-close', {})
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(calls).toBe(0)
  })
})

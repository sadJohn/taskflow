import { afterEach, describe, expect, it, vi } from 'vitest'
import { JobTimeoutError, withJobTimeout } from '../../../src/modules/jobs/job-timeout.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('withJobTimeout', () => {
  it('在超时时间内完成时返回原值并清理计时器', async () => {
    vi.useFakeTimers()
    await expect(withJobTimeout(Promise.resolve('ok'), 1000, 'job-1')).resolves.toBe('ok')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('原 Promise 拒绝时透传原始错误', async () => {
    await expect(
      withJobTimeout(Promise.reject(new Error('db down')), 1000, 'job-2'),
    ).rejects.toThrow('db down')
  })

  it('超时后以 JobTimeoutError 拒绝', async () => {
    vi.useFakeTimers()
    const pending = withJobTimeout(new Promise<never>(() => {}), 1000, 'job-3')
    const assertion = expect(pending).rejects.toBeInstanceOf(JobTimeoutError)
    await vi.advanceTimersByTimeAsync(1000)
    await assertion
    await expect(pending).rejects.toThrow('job-3')
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SingleflightService,
  SingleflightTimeoutError,
} from '../../../src/modules/cache/singleflight.service.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('SingleflightService', () => {
  it('合并相同 key 的并发调用，只执行一次 fn 并共享结果', async () => {
    const singleflight = new SingleflightService()
    let release!: (value: string) => void
    const fn = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve
        }),
    )

    const first = singleflight.do('k', fn)
    const second = singleflight.do('k', fn)
    expect(singleflight.inflightCount).toBe(1)

    await Promise.resolve()
    release('ok')
    await expect(Promise.all([first, second])).resolves.toEqual(['ok', 'ok'])
    expect(fn).toHaveBeenCalledOnce()
    expect(singleflight.inflightCount).toBe(0)
  })

  it('不同 key 互不阻塞', async () => {
    const singleflight = new SingleflightService()

    await expect(
      Promise.all([singleflight.do('a', async () => 'A'), singleflight.do('b', async () => 'B')]),
    ).resolves.toEqual(['A', 'B'])
  })

  it('fn 失败时所有等待者收到同一错误，清理后可重新执行', async () => {
    const singleflight = new SingleflightService()
    const error = new Error('db down')
    let rejectFn!: (error: Error) => void
    const fn = vi.fn(
      () =>
        new Promise<string>((_, reject) => {
          rejectFn = reject
        }),
    )

    const first = singleflight.do('k', fn)
    const second = singleflight.do('k', fn)
    await Promise.resolve()
    rejectFn(error)

    await expect(first).rejects.toBe(error)
    await expect(second).rejects.toBe(error)
    expect(singleflight.inflightCount).toBe(0)

    const retry = vi.fn().mockResolvedValue('ok')
    await expect(singleflight.do('k', retry)).resolves.toBe('ok')
    expect(retry).toHaveBeenCalledOnce()
  })

  it('超时后以 SingleflightTimeoutError 拒绝并清理 key，不取消原 fn', async () => {
    vi.useFakeTimers()
    const singleflight = new SingleflightService()
    let resolveFn!: (value: string) => void
    const fn = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveFn = resolve
        }),
    )

    const result = singleflight.do('k', fn, 1000).then(
      () => {
        throw new Error('should not resolve')
      },
      (error: unknown) => error,
    )
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(1000)

    const error = await result
    expect(error).toBeInstanceOf(SingleflightTimeoutError)
    expect(error).toMatchObject({ key: 'k', timeoutMs: 1000 })
    expect(singleflight.inflightCount).toBe(0)

    // 超时不会取消原 fn；超时后同 key 再次调用会启动新的执行
    resolveFn('late')
    const retry = vi.fn().mockResolvedValue('fresh')
    await expect(singleflight.do('k', retry, 1000)).resolves.toBe('fresh')
    expect(retry).toHaveBeenCalledOnce()
  })

  it('未传 timeoutMs 时不启用超时', async () => {
    const singleflight = new SingleflightService()
    let resolveFn!: (value: string) => void
    const fn = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveFn = resolve
        }),
    )

    const pending = singleflight.do('k', fn)
    await Promise.resolve()
    resolveFn('ok')
    await expect(pending).resolves.toBe('ok')
  })
})

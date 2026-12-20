export class JobTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'JobTimeoutError'
  }
}

/**
 * 为作业处理增加超时上限，避免 Worker 被长时间挂起的处理永久占用。
 * Promise.race 不会取消底层查询，但通知写入幂等，超时重试不会产生重复副作用。
 */
export async function withJobTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new JobTimeoutError(`任务执行超时: ${label} (${timeoutMs}ms)`))
    }, timeoutMs)
  })

  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
    }
  }
}

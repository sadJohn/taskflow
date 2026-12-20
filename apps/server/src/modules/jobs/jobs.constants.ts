import type { JobsOptions } from 'bullmq'

const DEFAULT_JOB_ATTEMPTS = 3
const DEFAULT_JOB_BACKOFF_MS = 1000

/** 全局默认作业配置：重试与过期清理，所有队列共享。 */
export const DEFAULT_JOB_OPTIONS = {
  attempts: DEFAULT_JOB_ATTEMPTS,
  backoff: { type: 'exponential', delay: DEFAULT_JOB_BACKOFF_MS },
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600, count: 5000 },
} satisfies JobsOptions

export const JOB_TIMEOUT_MS = 30_000

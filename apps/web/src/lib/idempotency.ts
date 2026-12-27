import { nanoid } from 'nanoid'

export interface PendingSubmission {
  key: string
  fingerprint: string
}

/**
 * 同一份提交内容重试时复用同一个幂等键，内容变化后生成新键；
 * 用于网络响应丢失后的安全重试。
 */
export function resolveIdempotencyKey(
  previous: PendingSubmission | null,
  fingerprint: string,
): PendingSubmission {
  if (previous && previous.fingerprint === fingerprint) {
    return previous
  }
  return { key: nanoid(), fingerprint }
}

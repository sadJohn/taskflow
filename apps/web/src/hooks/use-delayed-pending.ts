import { useEffect, useState } from 'react'

/** 骨架屏延迟阈值：加载短于该时长时不展示骨架，避免一闪而过的抖动 */
export const DEFAULT_SKELETON_DELAY_MS = 200

/**
 * 延迟显示加载状态：pending 持续超过 delay 后才返回 true，
 * pending 结束时立即返回 false，避免数据已就绪仍残留骨架。
 */
export function useDelayedPending(
  pending: boolean,
  delay: number = DEFAULT_SKELETON_DELAY_MS,
): boolean {
  const [delayed, setDelayed] = useState(false)

  useEffect(() => {
    if (!pending) {
      setDelayed(false)
      return
    }
    const timer = setTimeout(() => setDelayed(true), delay)
    return () => clearTimeout(timer)
  }, [pending, delay])

  return pending && delayed
}

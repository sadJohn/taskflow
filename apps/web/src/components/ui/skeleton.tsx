import type { ComponentProps, ReactNode } from 'react'
import { DEFAULT_SKELETON_DELAY_MS, useDelayedPending } from '@/hooks/use-delayed-pending'
import { cn } from '@/lib/utils'

export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  )
}

/**
 * 延迟显示骨架屏：加载时长不足 delay 时骨架不可见但仍占据与真实内容一致的尺寸，
 * 既避免一闪而过，也避免延迟期间空白造成的布局跳动。
 */
export function DelayedSkeleton({
  pending,
  delay = DEFAULT_SKELETON_DELAY_MS,
  className,
  children,
}: {
  pending: boolean
  delay?: number
  className?: string
  children: ReactNode
}) {
  const show = useDelayedPending(pending, delay)
  if (!pending) return null

  return (
    <div aria-hidden={!show} className={cn(!show && 'invisible', className)}>
      {children}
    </div>
  )
}

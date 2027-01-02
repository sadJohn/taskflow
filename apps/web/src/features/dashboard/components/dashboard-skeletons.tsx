import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * 仪表盘骨架屏：与真实区块使用同一套 Card / 内边距 / 字号行高，
 * 保证加载完成前后外框与内部占位尺寸一致，避免内容替换时页面跳动。
 */

/** 底部进度条为可选：只有「全部任务」卡片带进度条，高度比其他 KPI 卡片多 14px */
function StatCardSkeleton({ withProgress = false }: { withProgress?: boolean }) {
  return (
    <div className="rounded-lg border bg-card p-4 text-card-foreground shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <Skeleton className="h-5 w-16" />
        <Skeleton className="size-8 rounded-md" />
      </div>
      <div className="mt-2">
        <Skeleton className="h-8 w-14" />
      </div>
      <div className="mt-1">
        <Skeleton className="h-4 w-24" />
      </div>
      {withProgress ? (
        <div className="mt-2">
          <Skeleton className="h-1.5 w-full rounded-full" />
        </div>
      ) : null}
    </div>
  )
}

export function DashboardStatsSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
      {[0, 1, 2, 3].map((index) => (
        <StatCardSkeleton key={index} withProgress={index === 0} />
      ))}
    </div>
  )
}

export function DashboardTrendSkeleton() {
  return (
    <Card className="flex h-full w-full flex-col" aria-busy="true">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-5 w-44" />
        </div>
        <div className="flex items-center gap-1">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-[26px] w-11 rounded-md" />
          ))}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div className="mb-2 flex items-center gap-4">
          {[0, 1].map((index) => (
            <span key={index} className="flex items-center gap-1.5">
              <Skeleton className="size-2 rounded-full" />
              <Skeleton className="h-4 w-10" />
            </span>
          ))}
        </div>
        <Skeleton className="min-h-64 w-full flex-1" />
      </CardContent>
    </Card>
  )
}

export function DashboardStatusSkeleton() {
  return (
    <Card className="flex h-full flex-col" aria-busy="true">
      <CardHeader>
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-5 w-40" />
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div className="flex h-52 w-full shrink-0 items-center justify-center">
          <Skeleton className="size-44 rounded-full" />
        </div>
        <div className="mt-4 flex flex-1 flex-col justify-around gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <Skeleton className="size-2.5 rounded-full" />
                <Skeleton className="h-5 w-16" />
              </span>
              <span className="flex items-center gap-2">
                <Skeleton className="h-5 w-8" />
                <Skeleton className="h-4 w-10" />
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

const BREAKDOWN_SKELETON_WIDTHS = ['w-3/5', 'w-2/5', 'w-1/2', 'w-2/3'] as const

/** 优先级与项目分布卡片共用：头部 + 固定高度 192px 的横向条形图区域 */
function BreakdownCardSkeleton({ rows }: { rows: number }) {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-5 w-44" />
      </CardHeader>
      <CardContent>
        <div className="flex h-48 w-full flex-col justify-around gap-2">
          {BREAKDOWN_SKELETON_WIDTHS.slice(0, rows).map((width) => (
            <div key={width} className="flex items-center gap-2">
              <Skeleton className="h-4 w-10 shrink-0" />
              <Skeleton className={cn('h-4 rounded-sm', width)} />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export function DashboardPrioritySkeleton() {
  return <BreakdownCardSkeleton rows={4} />
}

export function DashboardProjectsSkeleton() {
  return <BreakdownCardSkeleton rows={3} />
}

/** 即将到期条数在加载前未知，用 3 条占位近似常见列表高度 */
export function DashboardUpcomingSkeleton() {
  return (
    <Card aria-busy="true">
      <CardHeader>
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-5 w-48" />
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {[0, 1, 2].map((index) => (
            <li key={index}>
              <div className="flex items-center justify-between gap-3 px-2 py-2.5">
                <div className="min-w-0 space-y-1">
                  <Skeleton className="h-5 w-40" />
                  <div className="flex items-center gap-1.5">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-24" />
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <Skeleton className="h-[22px] w-12 rounded-md" />
                  <Skeleton className="h-4 w-16" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

import { DASHBOARD_DEFAULT_TREND_DAYS, type DashboardQuery } from '@repo/shared'
import { Link } from '@tanstack/react-router'
import { Plus, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api-error'
import { cn } from '@/lib/utils'
import {
  DashboardPriorityCard,
  DashboardProjectsCard,
  DashboardStatusCard,
} from './components/dashboard-breakdown-cards'
import { DashboardStats } from './components/dashboard-stats'
import { DashboardTrendCard } from './components/dashboard-trend-card'
import { DashboardUpcomingCard } from './components/dashboard-upcoming-card'
import { resolveBrowserTimezone } from './dashboard-format'
import { useDashboardOverview } from './dashboard-hooks'

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-28 w-full" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 w-full lg:col-span-2" />
        <Skeleton className="h-80 w-full" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

export function DashboardPage() {
  const { t } = useTranslation()
  const [trendDays, setTrendDays] = useState<number>(DASHBOARD_DEFAULT_TREND_DAYS)
  const timezone = useMemo(resolveBrowserTimezone, [])
  const query = useMemo<DashboardQuery>(() => ({ timezone, trendDays }), [timezone, trendDays])
  const { data, isPending, isError, error, isFetching, refetch } = useDashboardOverview(query)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('dashboard.description')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={isFetching}
            onClick={() => {
              void refetch()
            }}
          >
            <RefreshCw className={cn('size-4', isFetching && 'animate-spin')} />
            {t('dashboard.refresh')}
          </Button>
          <Link to="/tasks/new" className={buttonVariants({ size: 'sm' })}>
            <Plus className="size-4" />
            {t('dashboard.newTask')}
          </Link>
        </div>
      </div>

      {isPending ? (
        <DashboardSkeleton />
      ) : isError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('dashboard.loadError')}</CardTitle>
            <CardDescription role="alert">
              {error instanceof ApiError ? error.message : t('common.internal_error')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                void refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : data.summary.totalTasks === 0 && data.projects.total === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('dashboard.empty.title')}</CardTitle>
            <CardDescription>{t('dashboard.empty.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/tasks/new" className={buttonVariants()}>
              <Plus className="size-4" />
              {t('dashboard.empty.action')}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <DashboardStats summary={data.summary} />
          <div className="grid gap-4 lg:grid-cols-3">
            {/* 外层占位 div 需允许卡片撑满，否则趋势卡片不会随网格行高拉伸，底部会与状态卡片错位 */}
            <div className="flex lg:col-span-2">
              <DashboardTrendCard
                trend={data.trend}
                trendDays={trendDays}
                onTrendDaysChange={setTrendDays}
                isFetching={isFetching}
              />
            </div>
            <DashboardStatusCard breakdown={data.statusBreakdown} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <DashboardPriorityCard breakdown={data.priorityBreakdown} />
            <DashboardProjectsCard projects={data.projects} />
          </div>
          <DashboardUpcomingCard tasks={data.upcoming} />
        </>
      )}
    </div>
  )
}

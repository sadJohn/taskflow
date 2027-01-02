import { DASHBOARD_DEFAULT_TREND_DAYS } from '@repo/shared'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Plus, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api-error'
import { cn } from '@/lib/utils'
import {
  DashboardPriorityCard,
  DashboardProjectsCard,
  DashboardStatusCard,
} from './components/dashboard-breakdown-cards'
import {
  DashboardPrioritySkeleton,
  DashboardProjectsSkeleton,
  DashboardStatsSkeleton,
  DashboardStatusSkeleton,
  DashboardTrendSkeleton,
  DashboardUpcomingSkeleton,
} from './components/dashboard-skeletons'
import { DashboardStats } from './components/dashboard-stats'
import { DashboardTrendCard } from './components/dashboard-trend-card'
import { DashboardUpcomingCard } from './components/dashboard-upcoming-card'
import { resolveBrowserTimezone } from './dashboard-format'
import {
  dashboardKeys,
  useDashboardProjects,
  useDashboardSummary,
  useDashboardTrends,
  useDashboardUpcoming,
} from './dashboard-hooks'

function DashboardSectionError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base">{t('dashboard.loadError')}</CardTitle>
        <CardDescription role="alert">
          {error instanceof ApiError ? error.message : t('common.internal_error')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </CardContent>
    </Card>
  )
}

export function DashboardPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [trendDays, setTrendDays] = useState<number>(DASHBOARD_DEFAULT_TREND_DAYS)
  const timezone = useMemo(resolveBrowserTimezone, [])

  const summaryQuery = useDashboardSummary({ timezone })
  const trendQuery = useDashboardTrends({ timezone, trendDays })
  const projectsQuery = useDashboardProjects()
  const upcomingQuery = useDashboardUpcoming()

  const isFetching =
    summaryQuery.isFetching ||
    trendQuery.isFetching ||
    projectsQuery.isFetching ||
    upcomingQuery.isFetching
  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: dashboardKeys.all })
  }

  // 各区块接口独立返回：先到的先展示，不再等待最慢的汇总/趋势查询
  const isEmpty = summaryQuery.data?.summary.totalTasks === 0 && projectsQuery.data?.total === 0

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('dashboard.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('dashboard.description')}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={isFetching} onClick={refreshAll}>
            <RefreshCw className={cn('size-4', isFetching && 'animate-spin')} />
            {t('dashboard.refresh')}
          </Button>
          <Link to="/tasks/new" className={buttonVariants({ size: 'sm' })}>
            <Plus className="size-4" />
            {t('dashboard.newTask')}
          </Link>
        </div>
      </div>

      {isEmpty ? (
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
          {summaryQuery.isPending ? (
            <DelayedSkeleton pending={summaryQuery.isPending}>
              <DashboardStatsSkeleton />
            </DelayedSkeleton>
          ) : summaryQuery.isError ? (
            <DashboardSectionError
              error={summaryQuery.error}
              onRetry={() => {
                void summaryQuery.refetch()
              }}
            />
          ) : (
            <DashboardStats summary={summaryQuery.data.summary} />
          )}

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="flex lg:col-span-2">
              {trendQuery.isPending ? (
                <DelayedSkeleton pending={trendQuery.isPending} className="flex-1">
                  <DashboardTrendSkeleton />
                </DelayedSkeleton>
              ) : trendQuery.isError ? (
                <DashboardSectionError
                  error={trendQuery.error}
                  onRetry={() => {
                    void trendQuery.refetch()
                  }}
                />
              ) : (
                <DashboardTrendCard
                  trend={trendQuery.data.trend}
                  trendDays={trendDays}
                  onTrendDaysChange={setTrendDays}
                  isFetching={trendQuery.isFetching}
                />
              )}
            </div>
            {summaryQuery.isPending ? (
              <DelayedSkeleton pending={summaryQuery.isPending} className="h-full">
                <DashboardStatusSkeleton />
              </DelayedSkeleton>
            ) : summaryQuery.isError ? (
              <DashboardSectionError
                error={summaryQuery.error}
                onRetry={() => {
                  void summaryQuery.refetch()
                }}
              />
            ) : (
              <DashboardStatusCard breakdown={summaryQuery.data.statusBreakdown} />
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {summaryQuery.isPending ? (
              <DelayedSkeleton pending={summaryQuery.isPending}>
                <DashboardPrioritySkeleton />
              </DelayedSkeleton>
            ) : summaryQuery.isError ? (
              <DashboardSectionError
                error={summaryQuery.error}
                onRetry={() => {
                  void summaryQuery.refetch()
                }}
              />
            ) : (
              <DashboardPriorityCard breakdown={summaryQuery.data.priorityBreakdown} />
            )}
            {projectsQuery.isPending ? (
              <DelayedSkeleton pending={projectsQuery.isPending}>
                <DashboardProjectsSkeleton />
              </DelayedSkeleton>
            ) : projectsQuery.isError ? (
              <DashboardSectionError
                error={projectsQuery.error}
                onRetry={() => {
                  void projectsQuery.refetch()
                }}
              />
            ) : (
              <DashboardProjectsCard projects={projectsQuery.data} />
            )}
          </div>

          {upcomingQuery.isPending ? (
            <DelayedSkeleton pending={upcomingQuery.isPending}>
              <DashboardUpcomingSkeleton />
            </DelayedSkeleton>
          ) : upcomingQuery.isError ? (
            <DashboardSectionError
              error={upcomingQuery.error}
              onRetry={() => {
                void upcomingQuery.refetch()
              }}
            />
          ) : (
            <DashboardUpcomingCard tasks={upcomingQuery.data.upcoming} />
          )}
        </>
      )}
    </div>
  )
}

import { DASHBOARD_TREND_DAY_OPTIONS, type DashboardTrendPoint } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useLanguage } from '@/hooks/use-language'
import { cn } from '@/lib/utils'
import { formatTrendDateFull, formatTrendDateShort, TREND_SERIES_COLORS } from '../dashboard-format'
import { ChartTooltipCard, type ChartTooltipItem } from './dashboard-chart-tooltip'

interface DashboardTrendCardProps {
  trend: DashboardTrendPoint[]
  trendDays: number
  onTrendDaysChange: (days: number) => void
  isFetching?: boolean
}

export function DashboardTrendCard({
  trend,
  trendDays,
  onTrendDaysChange,
  isFetching,
}: DashboardTrendCardProps) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const hasData = trend.some((point) => point.created > 0 || point.completed > 0)

  return (
    <Card className="flex h-full w-full flex-col">
      {/* 与同排卡片等高：内容区纵向撑开，图表吃掉剩余高度，保证底部对齐 */}
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="text-base">{t('dashboard.charts.trend.title')}</CardTitle>
          <CardDescription>{t('dashboard.charts.trend.description')}</CardDescription>
        </div>
        <div className="flex items-center gap-1">
          {DASHBOARD_TREND_DAY_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={days === trendDays}
              onClick={() => onTrendDaysChange(days)}
              className={cn(
                'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                days === trendDays
                  ? 'border-transparent bg-primary text-primary-foreground'
                  : 'border-input text-muted-foreground hover:bg-accent hover:text-foreground',
              )}
            >
              {t('dashboard.charts.trend.days', { n: days })}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div className="mb-2 flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: TREND_SERIES_COLORS.created }}
            />
            {t('dashboard.charts.trend.created')}
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ backgroundColor: TREND_SERIES_COLORS.completed }}
            />
            {t('dashboard.charts.trend.completed')}
          </span>
        </div>
        <div
          className={cn('min-h-64 w-full flex-1 transition-opacity', isFetching && 'opacity-60')}
          role="img"
          aria-label={t('dashboard.charts.trend.title')}
        >
          {hasData ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <defs>
                  <linearGradient id="dashboard-trend-created" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="dashboard-trend-completed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={16}
                  tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                  tickFormatter={(value: string) => formatTrendDateShort(value, language)}
                />
                <YAxis
                  allowDecimals={false}
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--border)' }}
                  content={(props) => {
                    if (!props.active || !props.payload?.length) return null
                    const title =
                      typeof props.label === 'string'
                        ? formatTrendDateFull(props.label, language)
                        : undefined
                    return (
                      <ChartTooltipCard
                        title={title}
                        items={props.payload.flatMap<ChartTooltipItem>((entry) => {
                          const key = String(entry.dataKey)
                          const value = typeof entry.value === 'number' ? entry.value : 0
                          if (key === 'created') {
                            return [
                              {
                                key,
                                label: t('dashboard.charts.trend.created'),
                                value,
                                color: TREND_SERIES_COLORS.created,
                              },
                            ]
                          }
                          if (key === 'completed') {
                            return [
                              {
                                key,
                                label: t('dashboard.charts.trend.completed'),
                                value,
                                color: TREND_SERIES_COLORS.completed,
                              },
                            ]
                          }
                          return []
                        })}
                      />
                    )
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="created"
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  fill="url(#dashboard-trend-created)"
                  dot={false}
                  activeDot={{ r: 3 }}
                />
                <Area
                  type="monotone"
                  dataKey="completed"
                  stroke="var(--chart-2)"
                  strokeWidth={2}
                  fill="url(#dashboard-trend-completed)"
                  dot={false}
                  activeDot={{ r: 3 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              {t('dashboard.charts.trend.empty')}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

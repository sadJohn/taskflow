import type {
  DashboardPriorityBreakdownItem,
  DashboardProjects,
  DashboardStatusBreakdownItem,
  TaskPriority,
} from '@repo/shared'
import { useTranslation } from 'react-i18next'
import {
  Bar,
  BarChart,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  PRIORITY_CHART_COLORS,
  PRIORITY_DISPLAY_ORDER,
  PRIORITY_LABEL_KEYS,
  STATUS_CHART_COLORS,
  STATUS_LABEL_KEYS,
} from '../dashboard-format'
import { ChartTooltipCard } from './dashboard-chart-tooltip'

function truncateLabel(value: string, maxLength = 8): string {
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
}

export function DashboardStatusCard({ breakdown }: { breakdown: DashboardStatusBreakdownItem[] }) {
  const { t } = useTranslation()
  const total = breakdown.reduce((sum, item) => sum + item.count, 0)

  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <CardTitle className="text-base">{t('dashboard.charts.status.title')}</CardTitle>
        <CardDescription>{t('dashboard.charts.status.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
        <div className="relative h-52 w-full shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={breakdown}
                dataKey="count"
                nameKey="status"
                innerRadius="62%"
                outerRadius="88%"
                paddingAngle={2}
                stroke="var(--card)"
                strokeWidth={2}
                isAnimationActive={false}
              >
                {breakdown.map((item) => (
                  <Cell key={item.status} fill={STATUS_CHART_COLORS[item.status]} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold tabular-nums">{total}</span>
            <span className="text-xs text-muted-foreground">
              {t('dashboard.charts.status.total')}
            </span>
          </div>
        </div>
        <div className="mt-4 flex flex-1 flex-col justify-around gap-2">
          {breakdown.map((item) => (
            <div key={item.status} className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: STATUS_CHART_COLORS[item.status] }}
                />
                {t(STATUS_LABEL_KEYS[item.status])}
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                <span className="font-medium">{item.count}</span>
                <span className="w-10 text-right text-xs text-muted-foreground">
                  {total > 0 ? Math.round((item.count * 100) / total) : 0}%
                </span>
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export function DashboardPriorityCard({
  breakdown,
}: {
  breakdown: DashboardPriorityBreakdownItem[]
}) {
  const { t } = useTranslation()
  // 展示时紧急排在最上方，与接口返回的 TASK_PRIORITIES 顺序解耦
  const sortedBreakdown = [...breakdown].sort(
    (a, b) =>
      PRIORITY_DISPLAY_ORDER.indexOf(a.priority) - PRIORITY_DISPLAY_ORDER.indexOf(b.priority),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('dashboard.charts.priority.title')}</CardTitle>
        <CardDescription>{t('dashboard.charts.priority.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-48 w-full" role="img" aria-label={t('dashboard.charts.priority.title')}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={sortedBreakdown}
              layout="vertical"
              margin={{ top: 4, right: 28, left: 0, bottom: 0 }}
            >
              <XAxis type="number" hide />
              <YAxis
                type="category"
                dataKey="priority"
                width={44}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                tickFormatter={(value: string) => t(PRIORITY_LABEL_KEYS[value as TaskPriority])}
              />
              <Tooltip
                cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
                content={({ active, payload }) => {
                  const item =
                    active && payload?.length
                      ? (payload[0]?.payload as DashboardPriorityBreakdownItem | undefined)
                      : undefined
                  if (!item) return null
                  return (
                    <ChartTooltipCard
                      items={[
                        {
                          key: item.priority,
                          label: t(PRIORITY_LABEL_KEYS[item.priority]),
                          value: item.count,
                          color: PRIORITY_CHART_COLORS[item.priority],
                        },
                      ]}
                    />
                  )
                }}
              />
              <Bar dataKey="count" radius={[0, 4, 4, 0]} barSize={16} isAnimationActive={false}>
                {sortedBreakdown.map((item) => (
                  <Cell key={item.priority} fill={PRIORITY_CHART_COLORS[item.priority]} />
                ))}
                <LabelList
                  dataKey="count"
                  position="right"
                  fill="var(--muted-foreground)"
                  fontSize={12}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}

export function DashboardProjectsCard({ projects }: { projects: DashboardProjects }) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('dashboard.charts.projects.title')}</CardTitle>
        <CardDescription>
          {t('dashboard.charts.projects.description', {
            total: projects.total,
            active: projects.active,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {projects.top.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
            {t('dashboard.charts.projects.empty')}
          </div>
        ) : (
          <div className="h-48 w-full" role="img" aria-label={t('dashboard.charts.projects.title')}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={projects.top}
                layout="vertical"
                margin={{ top: 4, right: 28, left: 0, bottom: 0 }}
              >
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={84}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }}
                  tickFormatter={(value: string) => truncateLabel(value)}
                />
                <Tooltip
                  cursor={{ fill: 'var(--muted)', opacity: 0.4 }}
                  content={({ active, payload }) => {
                    const item =
                      active && payload?.length
                        ? (payload[0]?.payload as DashboardProjects['top'][number] | undefined)
                        : undefined
                    if (!item) return null
                    return (
                      <ChartTooltipCard
                        title={item.name}
                        items={[
                          {
                            key: 'open',
                            label: t('dashboard.charts.projects.open'),
                            value: item.openTaskCount,
                            color: 'var(--chart-1)',
                          },
                        ]}
                      />
                    )
                  }}
                />
                <Bar
                  dataKey="openTaskCount"
                  fill="var(--chart-1)"
                  radius={[0, 4, 4, 0]}
                  barSize={16}
                  isAnimationActive={false}
                >
                  <LabelList
                    dataKey="openTaskCount"
                    position="right"
                    fill="var(--muted-foreground)"
                    fontSize={12}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

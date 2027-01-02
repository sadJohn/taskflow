import type { DashboardSummary, TaskDueScope, TaskStatus } from '@repo/shared'
import { Link } from '@tanstack/react-router'
import { CalendarClock, CirclePlay, ListTodo, type LucideIcon, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatedNumber } from '@/components/animated-number'
import { cn } from '@/lib/utils'
import { resolveBrowserTimezone } from '../dashboard-format'

interface TaskListSearch {
  status?: TaskStatus
  dueScope?: TaskDueScope
  timezone?: string
  sortBy?: 'dueAt'
  sortOrder?: 'asc' | 'desc'
}

interface StatCardProps {
  icon: LucideIcon
  label: string
  value: number
  hint: ReactNode
  to: '/tasks'
  search?: TaskListSearch
  tone?: 'default' | 'destructive'
  children?: ReactNode
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  to,
  search,
  tone = 'default',
  children,
}: StatCardProps) {
  return (
    <Link
      to={to}
      search={search}
      className="group block rounded-lg border bg-card p-4 text-card-foreground shadow-sm transition-colors hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground',
            tone === 'destructive' && 'bg-destructive/10 text-destructive',
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">
        <AnimatedNumber value={value} />
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{hint}</div>
      {children}
    </Link>
  )
}

export function DashboardStats({ summary }: { summary: DashboardSummary }) {
  const { t } = useTranslation()
  const timezone = resolveBrowserTimezone()

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        icon={ListTodo}
        label={t('dashboard.summary.totalTasks')}
        value={summary.totalTasks}
        to="/tasks"
        hint={t('dashboard.summary.completionRate', { rate: summary.completionRate })}
      >
        <div
          className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={summary.completionRate}
          aria-label={t('dashboard.summary.completionRate', { rate: summary.completionRate })}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${summary.completionRate}%` }}
          />
        </div>
      </StatCard>
      <StatCard
        icon={CirclePlay}
        label={t('dashboard.summary.inProgress')}
        value={summary.inProgress}
        to="/tasks"
        search={{ status: 'in_progress' }}
        hint={t('dashboard.summary.todoCount', { n: summary.todo })}
      />
      <StatCard
        icon={TriangleAlert}
        label={t('dashboard.summary.overdue')}
        value={summary.overdue}
        to="/tasks"
        search={{ dueScope: 'overdue', sortBy: 'dueAt', sortOrder: 'asc' }}
        tone={summary.overdue > 0 ? 'destructive' : 'default'}
        hint={t('dashboard.summary.dueToday', { n: summary.dueToday })}
      />
      <StatCard
        icon={CalendarClock}
        label={t('dashboard.summary.dueNext7Days')}
        value={summary.dueNext7Days}
        to="/tasks"
        search={{ dueScope: 'due_soon', timezone, sortBy: 'dueAt', sortOrder: 'asc' }}
        hint={t('dashboard.summary.assignedToMe', { n: summary.assignedToMe })}
      />
    </div>
  )
}

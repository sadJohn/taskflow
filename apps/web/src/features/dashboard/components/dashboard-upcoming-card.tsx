import type { DashboardUpcomingTask } from '@repo/shared'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { TaskPriorityBadge } from '@/features/tasks/components/task-priority-badge'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { cn } from '@/lib/utils'
import { getDueUrgency } from '../dashboard-format'

export function DashboardUpcomingCard({ tasks }: { tasks: DashboardUpcomingTask[] }) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const now = new Date()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('dashboard.upcoming.title')}</CardTitle>
        <CardDescription>{t('dashboard.upcoming.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {tasks.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {t('dashboard.upcoming.empty')}
          </p>
        ) : (
          <ul className="divide-y">
            {tasks.map((task) => {
              const urgency = getDueUrgency(task.dueAt, now)
              const urgencyLabel =
                urgency.kind === 'overdue'
                  ? urgency.days > 0
                    ? t('dashboard.upcoming.overdue', { days: urgency.days })
                    : t('dashboard.upcoming.overdueToday')
                  : urgency.kind === 'today'
                    ? t('dashboard.upcoming.today')
                    : t('dashboard.upcoming.inDays', { days: urgency.days })
              return (
                <li key={task.id}>
                  <Link
                    to="/tasks/$taskId"
                    params={{ taskId: task.id }}
                    className="flex items-center justify-between gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-sm font-medium">{task.title}</p>
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        <span>{task.projectName ?? t('dashboard.upcoming.noProject')}</span>
                        <span aria-hidden>·</span>
                        <span>{formatDateTime(task.dueAt, language)}</span>
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                      <TaskPriorityBadge priority={task.priority} />
                      <span
                        className={cn(
                          'text-xs font-medium whitespace-nowrap',
                          urgency.kind === 'overdue'
                            ? 'text-destructive'
                            : urgency.kind === 'today'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-muted-foreground',
                        )}
                      >
                        {urgencyLabel}
                      </span>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

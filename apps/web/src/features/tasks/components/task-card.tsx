import type { TaskDto } from '@repo/shared'
import { Link } from '@tanstack/react-router'
import { CalendarClock } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { Card } from '@/components/ui/card'
import { UserAvatar } from '@/components/user-avatar'
import { useIsUserOnline } from '@/features/presence/presence-query'
import { useLanguage } from '@/hooks/use-language'
import { listItemVariants } from '@/lib/motion'
import type { TaskAssignee } from '../task-assignee'
import { formatDueDate } from '../task-format'
import { TaskPriorityBadge } from './task-priority-badge'
import { TaskStatusBadge } from './task-status-badge'

export function TaskCard({ task, assignee }: { task: TaskDto; assignee?: TaskAssignee | null }) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const dueDate = formatDueDate(task.dueAt, language)
  const online = useIsUserOnline(assignee?.id ?? '')

  return (
    <motion.div
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
    >
      <Card className="relative flex items-end justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 space-y-2">
          <Link
            to="/tasks/$taskId"
            params={{ taskId: task.id }}
            className={`block truncate font-medium underline-offset-4 hover:underline ${assignee ? 'pr-8' : ''}`}
          >
            {task.title}
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <TaskStatusBadge status={task.status} />
            <TaskPriorityBadge priority={task.priority} />
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
          <CalendarClock className="size-3.5" />
          {dueDate ?? t('tasks.dueDate.none')}
        </span>
        {assignee ? (
          <UserAvatar
            name={assignee.name}
            imageUrl={assignee.imageUrl}
            size="xs"
            className="absolute right-3 top-3"
            online={online}
          />
        ) : null}
      </Card>
    </motion.div>
  )
}

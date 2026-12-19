import type { TaskStatus } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import type { TranslationKey } from '@/i18n'
import { cn } from '@/lib/utils'

const STATUS_LABEL_KEYS: Record<TaskStatus, TranslationKey> = {
  todo: 'tasks.status.todo',
  in_progress: 'tasks.status.in_progress',
  completed: 'tasks.status.completed',
}

const STATUS_CLASSNAMES: Record<TaskStatus, string> = {
  todo: 'border-transparent bg-slate-100 text-slate-700',
  in_progress: 'border-transparent bg-blue-100 text-blue-800',
  completed: 'border-transparent bg-green-100 text-green-800',
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const { t } = useTranslation()
  return (
    <Badge variant="secondary" className={cn(STATUS_CLASSNAMES[status])}>
      {t(STATUS_LABEL_KEYS[status])}
    </Badge>
  )
}

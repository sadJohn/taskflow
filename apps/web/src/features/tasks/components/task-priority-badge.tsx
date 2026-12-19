import type { TaskPriority } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import type { TranslationKey } from '@/i18n'
import { cn } from '@/lib/utils'

const PRIORITY_LABEL_KEYS: Record<TaskPriority, TranslationKey> = {
  low: 'tasks.priority.low',
  medium: 'tasks.priority.medium',
  high: 'tasks.priority.high',
  urgent: 'tasks.priority.urgent',
}

const PRIORITY_CLASSNAMES: Record<TaskPriority, string> = {
  low: 'border-transparent bg-slate-100 text-slate-700',
  medium: 'border-transparent bg-yellow-100 text-yellow-800',
  high: 'border-transparent bg-orange-100 text-orange-800',
  urgent: 'border-transparent bg-red-100 text-red-800',
}

export function TaskPriorityBadge({ priority }: { priority: TaskPriority }) {
  const { t } = useTranslation()
  return (
    <Badge variant="secondary" className={cn(PRIORITY_CLASSNAMES[priority])}>
      {t(PRIORITY_LABEL_KEYS[priority])}
    </Badge>
  )
}

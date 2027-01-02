import type { ActivityDto } from '@repo/shared'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { listItemVariants } from '@/lib/motion'
import { ACTIVITY_TYPE_LABEL_KEYS, getChangedFieldLabelKeys } from '../activity-format'

export function ActivityList({ activities }: { activities: ActivityDto[] }) {
  const { t } = useTranslation()
  const { language } = useLanguage()

  return (
    <ul className="space-y-3">
      <AnimatePresence mode="popLayout">
        {activities.map((activity) => {
          // 操作者账号注销后 actorId/actorName 为 null，展示兜底文案
          const actorName = activity.actorName ?? t('common.deletedUser')
          return (
            <motion.li
              key={activity.id}
              layout="position"
              variants={listItemVariants}
              initial="hidden"
              animate="visible"
              exit="exit"
              className="flex flex-wrap items-start justify-between gap-2 text-sm"
            >
              <div className="min-w-0 space-y-1">
                <p className="wrap-break-word">
                  <span className="font-medium">{actorName}</span>{' '}
                  <span>
                    {t(ACTIVITY_TYPE_LABEL_KEYS[activity.type], { title: activity.data.title })}
                  </span>
                </p>
                {activity.data.changes?.length ? (
                  <p className="text-xs text-muted-foreground">
                    {t('activities.fieldsChanged', {
                      fields: getChangedFieldLabelKeys(activity.data.changes)
                        .map((key) => t(key))
                        .join(', '),
                    })}
                  </p>
                ) : null}
              </div>
              <time className="shrink-0 text-xs text-muted-foreground">
                {formatDateTime(activity.createdAt, language)}
              </time>
            </motion.li>
          )
        })}
      </AnimatePresence>
    </ul>
  )
}

import { useTranslation } from 'react-i18next'
import { ACTIVITY_PAGE_SIZE, useTaskActivities } from '../activity-hooks'
import { ActivitySection } from './activity-section'

export function TaskActivitySection({ taskId }: { taskId: string }) {
  const { t } = useTranslation()
  const query = useTaskActivities(taskId, ACTIVITY_PAGE_SIZE)

  return <ActivitySection title={t('activities.taskTitle')} query={query} />
}

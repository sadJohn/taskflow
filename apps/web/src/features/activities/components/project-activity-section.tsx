import { useTranslation } from 'react-i18next'
import { ACTIVITY_PAGE_SIZE, useProjectActivities } from '../activity-hooks'
import { ActivitySection } from './activity-section'

export function ProjectActivitySection({ projectId }: { projectId: string }) {
  const { t } = useTranslation()
  const query = useProjectActivities(projectId, ACTIVITY_PAGE_SIZE)

  return <ActivitySection title={t('activities.projectTitle')} query={query} />
}

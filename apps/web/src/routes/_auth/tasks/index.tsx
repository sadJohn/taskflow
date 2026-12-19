import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export const Route = createFileRoute('/_auth/tasks/')({
  component: TasksPlaceholder,
})

function TasksPlaceholder() {
  const { t } = useTranslation()
  return <h1 className="text-2xl font-semibold">{t('nav.tasks')}</h1>
}

import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TaskForm } from '@/features/tasks/components/task-form'

interface TaskCreateSearch {
  projectId?: string
}

export const Route = createFileRoute('/_auth/tasks/new')({
  validateSearch: (search: Record<string, unknown>): TaskCreateSearch => ({
    projectId:
      typeof search.projectId === 'string' && search.projectId ? search.projectId : undefined,
  }),
  component: TaskCreatePage,
})

function TaskCreatePage() {
  const { t } = useTranslation()
  const { projectId } = Route.useSearch()
  const navigate = useNavigate()

  const goBack = (): void => {
    if (projectId) {
      void navigate({ to: '/projects/$projectId', params: { projectId } })
      return
    }
    void navigate({ to: '/tasks' })
  }

  return (
    <div className="space-y-3">
      {projectId ? (
        <Link
          to="/projects/$projectId"
          params={{ projectId }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t('projects.detail.back')}
        </Link>
      ) : (
        <Link
          to="/tasks"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {t('tasks.detail.back')}
        </Link>
      )}

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('tasks.form.createTitle')}</h1>
      </div>

      <TaskForm defaultProjectId={projectId} onCancel={goBack} onSubmitted={goBack} />
    </div>
  )
}

import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MarkdownContent } from '@/components/markdown-content'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { TaskActivitySection } from '@/features/activities/components/task-activity-section'
import { TaskComments } from '@/features/comments/components/task-comments'
import { useProject } from '@/features/projects/project-hooks'
import { TaskAssigneeSelect } from '@/features/tasks/components/task-assignee-select'
import { TaskAttachmentsSection } from '@/features/tasks/components/task-attachments'
import { TaskDeleteDialog } from '@/features/tasks/components/task-delete-dialog'
import { TaskFormDialog } from '@/features/tasks/components/task-form-dialog'
import { TaskPriorityBadge } from '@/features/tasks/components/task-priority-badge'
import { TaskStatusBadge } from '@/features/tasks/components/task-status-badge'
import { TaskStatusSelect } from '@/features/tasks/components/task-status-select'
import { formatDateTime, formatDueDate, hasDescription } from '@/features/tasks/task-format'
import { useTask } from '@/features/tasks/task-hooks'
import { useLanguage } from '@/hooks/use-language'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'

export const Route = createFileRoute('/_auth/tasks/$taskId')({
  component: TaskDetailPage,
})

function TaskDetailPage() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { taskId } = Route.useParams()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const { data: task, isPending, isError, error, refetch } = useTask(taskId)
  const projectQuery = useProject(task?.projectId ?? null)

  if (isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (isError) {
    const notFound = isApiErrorStatus(error, 404)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t(notFound ? 'tasks.detail.notFound' : 'tasks.loadError')}</CardTitle>
          {notFound ? null : (
            <CardDescription role="alert">
              {error instanceof ApiError ? error.message : t('common.internal_error')}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex gap-2">
          <Link to="/tasks" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft className="size-4" />
            {t('tasks.detail.back')}
          </Link>
          {notFound ? null : (
            <Button
              variant="outline"
              onClick={() => {
                void refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  if (!task) return null

  const dueDate = formatDueDate(task.dueAt, language)

  return (
    <div className="space-y-4">
      <Link
        to="/tasks"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t('tasks.detail.back')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight wrap-break-word">{task.title}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <TaskStatusBadge status={task.status} />
            <TaskPriorityBadge priority={task.priority} />
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={() => setEditOpen(true)}>
            <Pencil className="size-4" />
            {t('tasks.detail.edit')}
          </Button>
          <Button variant="outline" onClick={() => setDeleteOpen(true)}>
            <Trash2 className="size-4" />
            {t('tasks.detail.delete')}
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="space-y-6 p-6">
          <div className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              {t('tasks.detail.description')}
            </h2>
            {hasDescription(task.description) ? (
              <MarkdownContent className="text-sm">{task.description}</MarkdownContent>
            ) : (
              <p className="text-sm">{t('tasks.detail.noDescription')}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.status')}
              </div>
              <TaskStatusSelect task={task} />
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.priority')}
              </div>
              <div>
                <TaskPriorityBadge priority={task.priority} />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.project')}
              </div>
              <div className="text-sm">
                {task.projectId === null ? (
                  t('tasks.detail.personalTask')
                ) : (
                  <Link
                    to="/projects/$projectId"
                    params={{ projectId: task.projectId }}
                    className="underline-offset-4 hover:underline"
                  >
                    {projectQuery.data?.name ?? task.projectId}
                  </Link>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.assignee')}
              </div>
              <TaskAssigneeSelect task={task} />
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.dueDate')}
              </div>
              <div className="text-sm">{dueDate ?? t('tasks.dueDate.none')}</div>
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.createdAt')}
              </div>
              <div className="text-sm">{formatDateTime(task.createdAt, language)}</div>
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-medium text-muted-foreground">
                {t('tasks.detail.updatedAt')}
              </div>
              <div className="text-sm">{formatDateTime(task.updatedAt, language)}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <TaskAttachmentsSection taskId={task.id} />

      <TaskComments taskId={task.id} />
      <TaskActivitySection taskId={task.id} />

      <TaskFormDialog open={editOpen} onOpenChange={setEditOpen} task={task} />
      <TaskDeleteDialog task={task} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
  )
}

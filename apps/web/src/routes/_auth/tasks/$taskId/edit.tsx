import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { TaskForm } from '@/features/tasks/components/task-form'
import { useTask } from '@/features/tasks/task-hooks'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'

export const Route = createFileRoute('/_auth/tasks/$taskId/edit')({
  component: TaskEditPage,
})

function TaskEditPage() {
  const { t } = useTranslation()
  const { taskId } = Route.useParams()
  const navigate = useNavigate()
  const { data: task, isPending, isError, error, refetch } = useTask(taskId)

  const backToDetail = (): void => {
    void navigate({ to: '/tasks/$taskId', params: { taskId } })
  }

  if (isPending) {
    return (
      <DelayedSkeleton pending={isPending} className="space-y-3">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </DelayedSkeleton>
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

  return (
    <div className="space-y-3">
      <Link
        to="/tasks/$taskId"
        params={{ taskId }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t('tasks.form.backToDetail')}
      </Link>

      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('tasks.form.editTitle')}</h1>
      </div>

      <TaskForm task={task} onCancel={backToDetail} onSubmitted={backToDetail} />
    </div>
  )
}

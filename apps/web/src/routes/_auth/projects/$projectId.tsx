import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, Building2, Pencil, Plus, Trash2 } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pagination } from '@/components/pagination'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { ProjectActivitySection } from '@/features/activities/components/project-activity-section'
import { useOrganizations } from '@/features/organizations/organization-hooks'
import { usePresenceSync } from '@/features/presence/presence-query'
import { ProjectDeleteDialog } from '@/features/projects/components/project-delete-dialog'
import { ProjectFormDialog } from '@/features/projects/components/project-form-dialog'
import { ProjectMembersPanel } from '@/features/projects/components/project-members-panel'
import { useProject, useProjectMembers } from '@/features/projects/project-hooks'
import { TaskCard } from '@/features/tasks/components/task-card'
import { resolveTaskAssignee } from '@/features/tasks/task-assignee'
import { useTaskList } from '@/features/tasks/task-hooks'
import { DEFAULT_TASK_LIST_QUERY } from '@/features/tasks/task-query'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'

export const Route = createFileRoute('/_auth/projects/$projectId')({
  component: ProjectDetailPage,
})

function ProjectDetailPage() {
  const { t } = useTranslation()
  const { projectId } = Route.useParams()
  const [editOpen, setEditOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [taskPage, setTaskPage] = useState(1)

  const projectQuery = useProject(projectId)
  const { data: organizations = [] } = useOrganizations()
  const taskQuery = useTaskList({ ...DEFAULT_TASK_LIST_QUERY, projectId, page: taskPage })
  const membersQuery = useProjectMembers(projectId)
  const members = membersQuery.data ?? []
  const tasks = taskQuery.data?.items ?? []
  // 成员面板与任务卡负责人头像共用一份在线状态订阅：成员 id ∪ 负责人 id 去重
  const presenceUserIds = [
    ...new Set([
      ...members.map((member) => member.userId),
      ...tasks.map((task) => task.assigneeId).filter((id): id is string => id !== null),
    ]),
  ]
  usePresenceSync(presenceUserIds)

  if (projectQuery.isPending) {
    return (
      <DelayedSkeleton pending={projectQuery.isPending} className="space-y-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </DelayedSkeleton>
    )
  }

  if (projectQuery.isError) {
    const notFound = isApiErrorStatus(projectQuery.error, 404)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t(notFound ? 'projects.detail.notFound' : 'projects.loadError')}</CardTitle>
          {notFound ? null : (
            <CardDescription role="alert">
              {projectQuery.error instanceof ApiError
                ? projectQuery.error.message
                : t('common.internal_error')}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex gap-2">
          <Link to="/projects" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft className="size-4" />
            {t('projects.detail.back')}
          </Link>
          {notFound ? null : (
            <Button
              variant="outline"
              onClick={() => {
                void projectQuery.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  const project = projectQuery.data
  if (!project) return null
  const organization = project.orgId
    ? organizations.find((item) => item.id === project.orgId)
    : undefined

  return (
    <div className="space-y-4">
      <Link
        to="/projects"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t('projects.detail.back')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight wrap-break-word">{project.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={project.status === 'active' ? 'secondary' : 'outline'}>
              {t(`projects.status.${project.status}`)}
            </Badge>
            <Badge variant={project.role === 'owner' ? 'default' : 'secondary'}>
              {t(`projects.role.${project.role}`)}
            </Badge>
            {project.orgId ? (
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <Building2 className="size-3.5" />
                {t('projects.detail.organization')}:
                <Link
                  to="/organizations/$orgId"
                  params={{ orgId: project.orgId }}
                  className="text-foreground underline-offset-4 hover:underline"
                >
                  {organization?.name ?? project.orgId}
                </Link>
              </span>
            ) : null}
          </div>
        </div>
        {project.role === 'owner' ? (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" />
              {t('projects.detail.edit')}
            </Button>
            <Button variant="outline" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="size-4" />
              {t('projects.detail.delete')}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardContent className="space-y-2 p-4">
              <h2 className="text-sm font-medium text-muted-foreground">
                {t('projects.form.description')}
              </h2>
              <p className="text-sm whitespace-pre-wrap">
                {project.description ?? t('projects.noDescription')}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <CardTitle className="text-base">{t('projects.tasks.title')}</CardTitle>
              <Link to="/tasks/new" search={{ projectId: project.id }} className={buttonVariants()}>
                <Plus className="size-4" />
                {t('projects.tasks.create')}
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {taskQuery.isPending ? (
                <DelayedSkeleton pending={taskQuery.isPending} className="space-y-2">
                  {[0, 1, 2].map((index) => (
                    <Skeleton key={index} className="h-20 w-full" />
                  ))}
                </DelayedSkeleton>
              ) : taskQuery.isError ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-destructive" role="alert">
                    {taskQuery.error instanceof ApiError
                      ? taskQuery.error.message
                      : t('tasks.loadError')}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      void taskQuery.refetch()
                    }}
                  >
                    {t('common.retry')}
                  </Button>
                </div>
              ) : tasks.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('projects.tasks.empty')}</p>
              ) : (
                <>
                  <div className="space-y-3">
                    <AnimatePresence mode="popLayout">
                      {tasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          assignee={resolveTaskAssignee(task.assigneeId, members)}
                        />
                      ))}
                    </AnimatePresence>
                  </div>
                  <Pagination
                    page={taskQuery.data?.page ?? taskPage}
                    pageSize={taskQuery.data?.pageSize ?? DEFAULT_TASK_LIST_QUERY.pageSize}
                    total={taskQuery.data?.total ?? 0}
                    onPageChange={setTaskPage}
                  />
                </>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <ProjectMembersPanel project={project} />
          <ProjectActivitySection projectId={project.id} />
        </div>
      </div>

      {project.role === 'owner' ? (
        <>
          <ProjectFormDialog open={editOpen} onOpenChange={setEditOpen} project={project} />
          <ProjectDeleteDialog project={project} open={deleteOpen} onOpenChange={setDeleteOpen} />
        </>
      ) : null}
    </div>
  )
}

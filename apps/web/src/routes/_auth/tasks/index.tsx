import type { TaskListQuery } from '@repo/shared'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { usePresenceSync } from '@/features/presence/presence-query'
import { TaskCard } from '@/features/tasks/components/task-card'
import { TaskFilters } from '@/features/tasks/components/task-filters'
import { TaskPagination } from '@/features/tasks/components/task-pagination'
import { useTaskList } from '@/features/tasks/task-hooks'
import {
  DEFAULT_TASK_LIST_QUERY,
  isSameTaskListQuery,
  parseTaskListSearch,
} from '@/features/tasks/task-query'
import { useUserSummaries } from '@/features/users/users-query'
import { ApiError } from '@/lib/api-error'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_auth/tasks/')({
  // 路由层只保留可选查询参数类型，链接可不带 search；组件内再补齐默认值
  validateSearch: (search: Record<string, unknown>): Partial<TaskListQuery> =>
    parseTaskListSearch(search),
  component: TasksPage,
})

function TasksPage() {
  const { t } = useTranslation()
  const search = Route.useSearch()
  const query = parseTaskListSearch(search)
  const navigate = useNavigate()
  const { data, isPending, isError, error, isFetching, refetch } = useTaskList(query)

  const updateSearch = (patch: Partial<TaskListQuery>) => {
    const nextSearch = { ...search, ...patch }
    const nextQuery = parseTaskListSearch(nextSearch)
    // 查询条件未变化时导航不会触发重新查询，需主动 refetch 保证每次查询都有接口请求
    if (isSameTaskListQuery(query, nextQuery)) {
      void refetch()
      return
    }
    void navigate({
      to: '/tasks',
      search: nextSearch,
      replace: true,
    })
  }

  const hasFilters = Boolean(query.status || query.priority || query.q || query.dueScope)
  const resetFilters = () => {
    updateSearch({
      ...DEFAULT_TASK_LIST_QUERY,
      status: undefined,
      priority: undefined,
      q: undefined,
      dueScope: undefined,
      timezone: undefined,
    })
  }

  const items = data?.items ?? []

  // 钩子必须在任何条件渲染之前调用（早于下方 isPending/isError/空态分支）
  const assigneeIds = useMemo(
    () => items.map((task) => task.assigneeId).filter((id): id is string => id !== null),
    [items],
  )
  usePresenceSync(assigneeIds)
  const summaries = useUserSummaries(assigneeIds)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('tasks.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('tasks.description')}</p>
        </div>
        <Link to="/tasks/new" className={buttonVariants()}>
          <Plus className="size-4" />
          {t('tasks.form.createTitle')}
        </Link>
      </div>

      <TaskFilters query={query} onChange={updateSearch} />

      {isPending ? (
        <DelayedSkeleton pending={isPending} className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </DelayedSkeleton>
      ) : isError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('tasks.loadError')}</CardTitle>
            <CardDescription role="alert">
              {error instanceof ApiError ? error.message : t('common.internal_error')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                void refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{hasFilters ? t('tasks.empty.filtered') : t('tasks.empty.title')}</CardTitle>
            {hasFilters ? null : <CardDescription>{t('tasks.empty.hint')}</CardDescription>}
          </CardHeader>
          {hasFilters ? (
            <CardContent>
              <Button variant="outline" onClick={resetFilters}>
                {t('tasks.empty.reset')}
              </Button>
            </CardContent>
          ) : null}
        </Card>
      ) : (
        <>
          <div className={cn('space-y-3', isFetching && 'opacity-60 transition-opacity')}>
            <AnimatePresence mode="popLayout">
              {items.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  assignee={task.assigneeId ? (summaries.get(task.assigneeId) ?? null) : null}
                />
              ))}
            </AnimatePresence>
          </div>
          <TaskPagination
            page={data?.page ?? query.page}
            pageSize={data?.pageSize ?? query.pageSize}
            total={data?.total ?? 0}
            onPageChange={(page) => updateSearch({ page })}
          />
        </>
      )}
    </div>
  )
}

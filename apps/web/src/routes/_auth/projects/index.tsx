import type { ProjectListQuery } from '@repo/shared'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { AnimatePresence } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { useOrganizations } from '@/features/organizations/organization-hooks'
import { ProjectCard } from '@/features/projects/components/project-card'
import { ProjectFilters } from '@/features/projects/components/project-filters'
import { ProjectFormDialog } from '@/features/projects/components/project-form-dialog'
import { useProjectList } from '@/features/projects/project-hooks'
import {
  DEFAULT_PROJECT_LIST_QUERY,
  parseProjectListSearch,
} from '@/features/projects/project-query'
import { ApiError } from '@/lib/api-error'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_auth/projects/')({
  // 路由层只保留可选查询参数类型，链接可不带 search；组件内再补齐默认值
  validateSearch: (search: Record<string, unknown>): Partial<ProjectListQuery> =>
    parseProjectListSearch(search),
  component: ProjectsPage,
})

function ProjectsPage() {
  const { t } = useTranslation()
  const search = Route.useSearch()
  const query = parseProjectListSearch(search)
  const navigate = useNavigate()
  const [createOpen, setCreateOpen] = useState(false)
  const { data, isPending, isError, error, isFetching, refetch } = useProjectList(query)
  const { data: organizations = [] } = useOrganizations()
  const organizationNames = new Map(
    organizations.map((organization) => [organization.id, organization.name]),
  )

  const updateSearch = (patch: Partial<ProjectListQuery>) => {
    void navigate({
      to: '/projects',
      search: { ...search, ...patch },
      replace: true,
    })
  }

  const hasFilters = Boolean(query.status || query.orgId)
  const resetFilters = () => {
    updateSearch({
      ...DEFAULT_PROJECT_LIST_QUERY,
      status: undefined,
      orgId: undefined,
    })
  }

  const items = data?.items ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('projects.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('projects.description')}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          {t('projects.form.createTitle')}
        </Button>
      </div>

      <ProjectFilters
        query={query}
        onChange={updateSearch}
        organizations={organizations}
        isFetching={isFetching}
      />

      {isPending ? (
        <DelayedSkeleton pending={isPending} className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-28 w-full" />
          ))}
        </DelayedSkeleton>
      ) : isError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('projects.loadError')}</CardTitle>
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
            <CardTitle>
              {hasFilters ? t('projects.empty.filtered') : t('projects.empty.title')}
            </CardTitle>
            {hasFilters ? null : <CardDescription>{t('projects.empty.hint')}</CardDescription>}
          </CardHeader>
          {hasFilters ? (
            <CardContent>
              <Button variant="outline" onClick={resetFilters}>
                {t('projects.empty.reset')}
              </Button>
            </CardContent>
          ) : null}
        </Card>
      ) : (
        <>
          <div className={cn('space-y-3', isFetching && 'opacity-60 transition-opacity')}>
            <AnimatePresence mode="popLayout">
              {items.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  organizationName={
                    project.orgId ? organizationNames.get(project.orgId) : undefined
                  }
                />
              ))}
            </AnimatePresence>
          </div>
          <Pagination
            page={data?.page ?? query.page}
            pageSize={data?.pageSize ?? query.pageSize}
            total={data?.total ?? 0}
            onPageChange={(page) => updateSearch({ page })}
          />
        </>
      )}

      <ProjectFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}

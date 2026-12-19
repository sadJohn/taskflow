import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api-error'
import { useProjectActivities } from '../activity-hooks'
import { ActivityList } from './activity-list'

const ACTIVITY_PAGE_SIZE = 10

export function ProjectActivitySection({ projectId }: { projectId: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const query = { page, pageSize: ACTIVITY_PAGE_SIZE }
  const activitiesQuery = useProjectActivities(projectId, query)
  const activities = activitiesQuery.data?.items ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('activities.projectTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {activitiesQuery.isPending ? (
          <div className="space-y-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : activitiesQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm text-destructive" role="alert">
                {t('activities.loadError')}
              </p>
              <p className="text-xs text-muted-foreground">
                {activitiesQuery.error instanceof ApiError
                  ? activitiesQuery.error.message
                  : t('common.internal_error')}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                void activitiesQuery.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : activities.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('activities.empty')}</p>
        ) : (
          <>
            <ActivityList activities={activities} />
            <Pagination
              page={activitiesQuery.data?.page ?? page}
              pageSize={activitiesQuery.data?.pageSize ?? ACTIVITY_PAGE_SIZE}
              total={activitiesQuery.data?.total ?? 0}
              onPageChange={setPage}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

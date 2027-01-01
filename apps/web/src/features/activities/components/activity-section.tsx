import type { ActivityDto, CursorPaginated } from '@repo/shared'
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api-error'
import { ActivityList } from './activity-list'

export type ActivityInfiniteQuery = UseInfiniteQueryResult<
  InfiniteData<CursorPaginated<ActivityDto>, string | undefined>,
  Error
>

interface ActivitySectionProps {
  title: string
  query: ActivityInfiniteQuery
}

export function ActivitySection({ title, query }: ActivitySectionProps) {
  const { t } = useTranslation()
  const activities = query.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {query.isPending ? (
          <div className="space-y-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-10 w-full" />
            ))}
          </div>
        ) : query.isError && !query.data ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm text-destructive" role="alert">
                {t('activities.loadError')}
              </p>
              <p className="text-xs text-muted-foreground">
                {query.error instanceof ApiError ? query.error.message : t('common.internal_error')}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                void query.refetch()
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
            {query.hasNextPage ? (
              <div className="flex flex-col items-center gap-2">
                {query.isFetchNextPageError ? (
                  <p className="text-xs text-destructive" role="alert">
                    {t('activities.loadMoreError')}
                  </p>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={query.isFetchingNextPage}
                  onClick={() => {
                    void query.fetchNextPage()
                  }}
                >
                  {query.isFetchingNextPage ? <Loader2 className="size-4 animate-spin" /> : null}
                  {query.isFetchingNextPage
                    ? t('activities.loadingMore')
                    : t('activities.loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}

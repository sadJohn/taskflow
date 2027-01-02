import type { DashboardQuery } from '@repo/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getDashboardOverview } from './dashboard-api'

export const dashboardKeys = {
  all: ['dashboard'] as const,
  overview: (query: DashboardQuery) => [...dashboardKeys.all, 'overview', query] as const,
}

export function useDashboardOverview(query: DashboardQuery) {
  return useQuery({
    queryKey: dashboardKeys.overview(query),
    queryFn: () => getDashboardOverview(query),
    placeholderData: keepPreviousData,
  })
}

import type { DashboardSummaryQuery, DashboardTrendQuery } from '@repo/shared'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  getDashboardProjects,
  getDashboardSummary,
  getDashboardTrends,
  getDashboardUpcoming,
} from './dashboard-api'

export const dashboardKeys = {
  all: ['dashboard'] as const,
  summary: (query: DashboardSummaryQuery) => [...dashboardKeys.all, 'summary', query] as const,
  trends: (query: DashboardTrendQuery) => [...dashboardKeys.all, 'trends', query] as const,
  projects: () => [...dashboardKeys.all, 'projects'] as const,
  upcoming: () => [...dashboardKeys.all, 'upcoming'] as const,
}

export function useDashboardSummary(query: DashboardSummaryQuery) {
  return useQuery({
    queryKey: dashboardKeys.summary(query),
    queryFn: () => getDashboardSummary(query),
    placeholderData: keepPreviousData,
  })
}

export function useDashboardTrends(query: DashboardTrendQuery) {
  return useQuery({
    queryKey: dashboardKeys.trends(query),
    queryFn: () => getDashboardTrends(query),
    placeholderData: keepPreviousData,
  })
}

export function useDashboardProjects() {
  return useQuery({
    queryKey: dashboardKeys.projects(),
    queryFn: getDashboardProjects,
  })
}

export function useDashboardUpcoming() {
  return useQuery({
    queryKey: dashboardKeys.upcoming(),
    queryFn: getDashboardUpcoming,
  })
}

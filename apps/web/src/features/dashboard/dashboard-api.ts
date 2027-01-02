import type {
  DashboardProjects,
  DashboardSummaryQuery,
  DashboardSummaryResponse,
  DashboardTrendQuery,
  DashboardTrendResponse,
  DashboardUpcomingResponse,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function toDashboardSummarySearchParams(query: DashboardSummaryQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('timezone', query.timezone)
  return params
}

export function toDashboardTrendSearchParams(query: DashboardTrendQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('timezone', query.timezone)
  params.set('trendDays', String(query.trendDays))
  return params
}

export function getDashboardSummary(
  query: DashboardSummaryQuery,
): Promise<DashboardSummaryResponse> {
  return request<DashboardSummaryResponse>('dashboard/summary', {
    searchParams: toDashboardSummarySearchParams(query),
  })
}

export function getDashboardTrends(query: DashboardTrendQuery): Promise<DashboardTrendResponse> {
  return request<DashboardTrendResponse>('dashboard/trends', {
    searchParams: toDashboardTrendSearchParams(query),
  })
}

export function getDashboardProjects(): Promise<DashboardProjects> {
  return request<DashboardProjects>('dashboard/projects')
}

export function getDashboardUpcoming(): Promise<DashboardUpcomingResponse> {
  return request<DashboardUpcomingResponse>('dashboard/upcoming')
}

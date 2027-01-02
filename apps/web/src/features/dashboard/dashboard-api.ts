import type { DashboardOverview, DashboardQuery } from '@repo/shared'
import { request } from '@/lib/api-client'

export function toDashboardSearchParams(query: DashboardQuery): URLSearchParams {
  const params = new URLSearchParams()
  params.set('timezone', query.timezone)
  params.set('trendDays', String(query.trendDays))
  return params
}

export function getDashboardOverview(query: DashboardQuery): Promise<DashboardOverview> {
  return request<DashboardOverview>('dashboard', {
    searchParams: toDashboardSearchParams(query),
  })
}

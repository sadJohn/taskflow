import type {
  DashboardProjects,
  DashboardSummaryResponse,
  DashboardTrendResponse,
  DashboardUpcomingResponse,
} from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getDashboardProjects,
  getDashboardSummary,
  getDashboardTrends,
  getDashboardUpcoming,
  toDashboardSummarySearchParams,
  toDashboardTrendSearchParams,
} from '@/features/dashboard/dashboard-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

function readRequest(call: unknown[] | undefined): Request {
  if (!call) throw new Error('fetch 未被调用')
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const summary: DashboardSummaryResponse = {
  timezone: 'Asia/Shanghai',
  summary: {
    totalTasks: 1,
    todo: 1,
    inProgress: 0,
    completed: 0,
    completionRate: 0,
    overdue: 0,
    dueToday: 0,
    dueNext7Days: 0,
    assignedToMe: 0,
  },
  statusBreakdown: [
    { status: 'todo', count: 1 },
    { status: 'in_progress', count: 0 },
    { status: 'completed', count: 0 },
  ],
  priorityBreakdown: [
    { priority: 'low', count: 0 },
    { priority: 'medium', count: 1 },
    { priority: 'high', count: 0 },
    { priority: 'urgent', count: 0 },
  ],
}

describe('toDashboardSummarySearchParams / toDashboardTrendSearchParams', () => {
  it('汇总参数只带时区，趋势参数带时区与天数', () => {
    const summaryParams = toDashboardSummarySearchParams({ timezone: 'Asia/Shanghai' })
    expect(summaryParams.get('timezone')).toBe('Asia/Shanghai')
    expect(summaryParams.get('trendDays')).toBeNull()

    const trendParams = toDashboardTrendSearchParams({ timezone: 'Asia/Shanghai', trendDays: 14 })
    expect(trendParams.get('timezone')).toBe('Asia/Shanghai')
    expect(trendParams.get('trendDays')).toBe('14')
  })
})

describe('仪表盘拆分接口', () => {
  it('getDashboardSummary 请求 /api/dashboard/summary', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(summary))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getDashboardSummary({ timezone: 'Asia/Shanghai' })

    const request = readRequest(fetchMock.mock.calls[0])
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/dashboard/summary')
    expect(url.searchParams.get('timezone')).toBe('Asia/Shanghai')
    expect(result).toEqual(summary)
  })

  it('getDashboardTrends 请求 /api/dashboard/trends 并携带趋势参数', async () => {
    const trends: DashboardTrendResponse = {
      timezone: 'Asia/Shanghai',
      trendDays: 14,
      trend: [],
    }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(trends))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getDashboardTrends({ timezone: 'Asia/Shanghai', trendDays: 14 })

    const request = readRequest(fetchMock.mock.calls[0])
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/dashboard/trends')
    expect(url.searchParams.get('timezone')).toBe('Asia/Shanghai')
    expect(url.searchParams.get('trendDays')).toBe('14')
    expect(result).toEqual(trends)
  })

  it('getDashboardProjects 请求 /api/dashboard/projects', async () => {
    const projects: DashboardProjects = { total: 0, active: 0, top: [] }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(projects))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getDashboardProjects()

    const request = readRequest(fetchMock.mock.calls[0])
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/dashboard/projects')
    expect(result).toEqual(projects)
  })

  it('getDashboardUpcoming 请求 /api/dashboard/upcoming', async () => {
    const upcoming: DashboardUpcomingResponse = { upcoming: [] }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(upcoming))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getDashboardUpcoming()

    const request = readRequest(fetchMock.mock.calls[0])
    const url = new URL(request.url)
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/dashboard/upcoming')
    expect(result).toEqual(upcoming)
  })
})

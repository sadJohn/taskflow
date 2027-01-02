import type { DashboardOverview, DashboardQuery } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDashboardOverview, toDashboardSearchParams } from '@/features/dashboard/dashboard-api'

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

describe('toDashboardSearchParams', () => {
  it('输出时区与趋势天数', () => {
    const params = toDashboardSearchParams({ timezone: 'Asia/Shanghai', trendDays: 14 })
    expect(params.get('timezone')).toBe('Asia/Shanghai')
    expect(params.get('trendDays')).toBe('14')
  })
})

describe('getDashboardOverview', () => {
  it('请求 /api/dashboard 并返回 data 主体', async () => {
    const overview = {
      generatedAt: '2027-01-02T04:00:00.000Z',
      timezone: 'Asia/Shanghai',
      trendDays: 7,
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
      trend: [],
      projects: { total: 0, active: 0, top: [] },
      upcoming: [],
    } satisfies DashboardOverview
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(overview))
    vi.stubGlobal('fetch', fetchMock)
    const query: DashboardQuery = { timezone: 'Asia/Shanghai', trendDays: 14 }

    const result = await getDashboardOverview(query)

    const request = readRequest(fetchMock.mock.calls[0])
    const url = new URL(request.url)
    expect(request.method).toBe('GET')
    expect(`${url.origin}${url.pathname}`).toBe('http://localhost:3000/api/dashboard')
    expect(url.searchParams.get('timezone')).toBe('Asia/Shanghai')
    expect(url.searchParams.get('trendDays')).toBe('14')
    expect(result).toEqual(overview)
  })
})

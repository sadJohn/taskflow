import { describe, expect, it, vi } from 'vitest'
import type { DashboardCacheService } from '../../../src/modules/cache/dashboard-cache.service.js'
import type { DashboardRepository } from '../../../src/modules/dashboard/dashboard.repository.js'
import {
  buildLocalDateRange,
  DashboardService,
} from '../../../src/modules/dashboard/dashboard.service.js'

describe('buildLocalDateRange', () => {
  it('生成以今天结尾的连续日期序列', () => {
    expect(buildLocalDateRange('2027-01-02', 3)).toEqual(['2026-12-31', '2027-01-01', '2027-01-02'])
  })

  it('跨月跨年时按 UTC 日历回退', () => {
    expect(buildLocalDateRange('2027-01-01', 7)).toEqual([
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])
  })

  it('非法日期直接抛错，避免静默生成错误序列', () => {
    expect(() => buildLocalDateRange('2027/01/01', 7)).toThrow('非法的本地日期')
  })
})

describe('DashboardService', () => {
  function setup() {
    const repository = {
      getSummaryAndMatrix: vi.fn(),
      getLocalToday: vi.fn(),
      countCreatedByDay: vi.fn(),
      countCompletedByDay: vi.fn(),
      getProjectCounts: vi.fn(),
      getTopProjectsByOpenTasks: vi.fn(),
      getUpcomingTasks: vi.fn(),
    }
    const cache = {
      getOrSet: vi.fn(
        async (_userId: string, _scope: string, _suffix: string, loader: () => Promise<unknown>) =>
          loader(),
      ),
      invalidateUsers: vi.fn(),
    }
    const service = new DashboardService(
      repository as unknown as DashboardRepository,
      cache as unknown as DashboardCacheService,
    )
    return { service, repository, cache }
  }

  it('汇总与状态/优先级分布来自同一次扫描结果，并按固定顺序补齐', async () => {
    const { service, repository, cache } = setup()
    repository.getSummaryAndMatrix.mockResolvedValue({
      summary: {
        today: '2027-01-02',
        totalTasks: 4,
        todo: 1,
        inProgress: 1,
        completed: 2,
        overdue: 1,
        dueToday: 0,
        dueNext7Days: 1,
        assignedToMe: 0,
      },
      matrix: [
        { status: 'todo', priority: 'urgent', count: 1 },
        { status: 'in_progress', priority: 'high', count: 1 },
        { status: 'completed', priority: 'urgent', count: 2 },
      ],
    })

    const result = await service.getSummary('u1', { timezone: 'Asia/Shanghai' })

    expect(cache.getOrSet).toHaveBeenCalledWith(
      'u1',
      'summary',
      'Asia/Shanghai',
      expect.any(Function),
    )
    expect(repository.getSummaryAndMatrix).toHaveBeenCalledWith('u1', 'Asia/Shanghai')
    expect(result).toEqual({
      timezone: 'Asia/Shanghai',
      summary: {
        totalTasks: 4,
        todo: 1,
        inProgress: 1,
        completed: 2,
        completionRate: 50,
        overdue: 1,
        dueToday: 0,
        dueNext7Days: 1,
        assignedToMe: 0,
      },
      statusBreakdown: [
        { status: 'todo', count: 1 },
        { status: 'in_progress', count: 1 },
        { status: 'completed', count: 2 },
      ],
      // 优先级只统计未完成任务，已完成任务不计入
      priorityBreakdown: [
        { priority: 'low', count: 0 },
        { priority: 'medium', count: 0 },
        { priority: 'high', count: 1 },
        { priority: 'urgent', count: 1 },
      ],
    })
  })

  it('没有任何任务时完成率为 0，分布仍补齐全部枚举', async () => {
    const { service, repository } = setup()
    repository.getSummaryAndMatrix.mockResolvedValue({
      summary: {
        today: '2027-01-02',
        totalTasks: 0,
        todo: 0,
        inProgress: 0,
        completed: 0,
        overdue: 0,
        dueToday: 0,
        dueNext7Days: 0,
        assignedToMe: 0,
      },
      matrix: [],
    })

    const result = await service.getSummary('u1', { timezone: 'UTC' })

    expect(result.summary.completionRate).toBe(0)
    expect(result.statusBreakdown.map((item) => item.status)).toEqual([
      'todo',
      'in_progress',
      'completed',
    ])
    expect(result.priorityBreakdown.map((item) => item.priority)).toEqual([
      'low',
      'medium',
      'high',
      'urgent',
    ])
  })

  it('趋势按天数补零并合并每日新建与完成数量', async () => {
    const { service, repository, cache } = setup()
    repository.getLocalToday.mockResolvedValue('2027-01-02')
    repository.countCreatedByDay.mockResolvedValue([
      { date: '2027-01-01', count: 2 },
      { date: '2027-01-02', count: 1 },
    ])
    repository.countCompletedByDay.mockResolvedValue([{ date: '2027-01-02', count: 1 }])

    const result = await service.getTrends('u1', { timezone: 'Asia/Shanghai', trendDays: 7 })

    expect(cache.getOrSet).toHaveBeenCalledWith(
      'u1',
      'trends',
      'Asia/Shanghai:7',
      expect.any(Function),
    )
    expect(repository.countCreatedByDay).toHaveBeenCalledWith('u1', 'Asia/Shanghai', 7)
    expect(repository.countCompletedByDay).toHaveBeenCalledWith('u1', 'Asia/Shanghai', 7)
    expect(result).toEqual({
      timezone: 'Asia/Shanghai',
      trendDays: 7,
      trend: [
        { date: '2026-12-27', created: 0, completed: 0 },
        { date: '2026-12-28', created: 0, completed: 0 },
        { date: '2026-12-29', created: 0, completed: 0 },
        { date: '2026-12-30', created: 0, completed: 0 },
        { date: '2026-12-31', created: 0, completed: 0 },
        { date: '2027-01-01', created: 2, completed: 0 },
        { date: '2027-01-02', created: 1, completed: 1 },
      ],
    })
  })

  it('趋势在没有任务数据时仍按天数补零', async () => {
    const { service, repository } = setup()
    repository.getLocalToday.mockResolvedValue('2027-01-02')
    repository.countCreatedByDay.mockResolvedValue([])
    repository.countCompletedByDay.mockResolvedValue([])

    const result = await service.getTrends('u1', { timezone: 'UTC', trendDays: 14 })

    expect(result.trend).toHaveLength(14)
    expect(result.trend.every((point) => point.created === 0 && point.completed === 0)).toBe(true)
  })

  it('项目统计合并总数、活跃数与 Top 项目', async () => {
    const { service, repository, cache } = setup()
    repository.getProjectCounts.mockResolvedValue({ total: 2, active: 1 })
    repository.getTopProjectsByOpenTasks.mockResolvedValue([
      { projectId: 'p1', name: '项目一', openTaskCount: 1, totalTaskCount: 3 },
    ])

    const result = await service.getProjects('u1')

    expect(cache.getOrSet).toHaveBeenCalledWith('u1', 'projects', '', expect.any(Function))
    expect(repository.getTopProjectsByOpenTasks).toHaveBeenCalledWith('u1', 5)
    expect(result).toEqual({
      total: 2,
      active: 1,
      top: [{ projectId: 'p1', name: '项目一', openTaskCount: 1, totalTaskCount: 3 }],
    })
  })

  it('即将到期列表过滤无截止时间行，dueAt 转为 UTC ISO 字符串', async () => {
    const { service, repository, cache } = setup()
    repository.getUpcomingTasks.mockResolvedValue([
      {
        id: 't1',
        title: '逾期任务',
        status: 'todo',
        priority: 'urgent',
        dueAt: new Date('2027-01-01T04:00:00.000Z'),
        projectId: null,
        projectName: null,
      },
      {
        id: 't2',
        title: '无截止时间',
        status: 'todo',
        priority: 'low',
        dueAt: null,
        projectId: null,
        projectName: null,
      },
    ])

    const result = await service.getUpcoming('u1')

    expect(cache.getOrSet).toHaveBeenCalledWith('u1', 'upcoming', '', expect.any(Function))
    expect(repository.getUpcomingTasks).toHaveBeenCalledWith('u1', 6)
    expect(result).toEqual({
      upcoming: [
        {
          id: 't1',
          title: '逾期任务',
          status: 'todo',
          priority: 'urgent',
          dueAt: '2027-01-01T04:00:00.000Z',
          projectId: null,
          projectName: null,
        },
      ],
    })
  })
})

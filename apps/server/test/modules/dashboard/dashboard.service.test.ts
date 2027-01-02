import { describe, expect, it, vi } from 'vitest'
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

describe('DashboardService.getOverview', () => {
  function setup() {
    const repository = {
      getSummary: vi.fn(),
      getStatusPriorityMatrix: vi.fn(),
      countCreatedByDay: vi.fn(),
      countCompletedByDay: vi.fn(),
      getProjectCounts: vi.fn(),
      getTopProjectsByOpenTasks: vi.fn(),
      getUpcomingTasks: vi.fn(),
    }
    const service = new DashboardService(repository as unknown as DashboardRepository)
    return { service, repository }
  }

  it('按固定顺序补零输出分布与趋势，计算完成率并映射可空字段', async () => {
    const { service, repository } = setup()
    repository.getSummary.mockResolvedValue({
      today: '2027-01-02',
      totalTasks: 4,
      todo: 1,
      inProgress: 1,
      completed: 2,
      overdue: 1,
      dueToday: 0,
      dueNext7Days: 1,
      assignedToMe: 0,
    })
    repository.getStatusPriorityMatrix.mockResolvedValue([
      { status: 'todo', priority: 'urgent', count: 1 },
      { status: 'in_progress', priority: 'high', count: 1 },
      { status: 'completed', priority: 'urgent', count: 2 },
    ])
    repository.countCreatedByDay.mockResolvedValue([
      { date: '2027-01-01', count: 2 },
      { date: '2027-01-02', count: 1 },
    ])
    repository.countCompletedByDay.mockResolvedValue([{ date: '2027-01-02', count: 1 }])
    repository.getProjectCounts.mockResolvedValue({ total: 2, active: 1 })
    repository.getTopProjectsByOpenTasks.mockResolvedValue([
      { projectId: 'p1', name: '项目一', openTaskCount: 1, totalTaskCount: 3 },
    ])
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

    const result = await service.getOverview('u1', { timezone: 'Asia/Shanghai', trendDays: 7 })

    expect(repository.getSummary).toHaveBeenCalledWith('u1', 'Asia/Shanghai')
    expect(repository.getTopProjectsByOpenTasks).toHaveBeenCalledWith('u1', 5)
    expect(repository.getUpcomingTasks).toHaveBeenCalledWith('u1', 6)
    expect(result.summary).toEqual({
      totalTasks: 4,
      todo: 1,
      inProgress: 1,
      completed: 2,
      completionRate: 50,
      overdue: 1,
      dueToday: 0,
      dueNext7Days: 1,
      assignedToMe: 0,
    })
    expect(result.statusBreakdown).toEqual([
      { status: 'todo', count: 1 },
      { status: 'in_progress', count: 1 },
      { status: 'completed', count: 2 },
    ])
    // 优先级只统计未完成任务，已完成任务不计入
    expect(result.priorityBreakdown).toEqual([
      { priority: 'low', count: 0 },
      { priority: 'medium', count: 0 },
      { priority: 'high', count: 1 },
      { priority: 'urgent', count: 1 },
    ])
    expect(result.trend).toHaveLength(7)
    expect(result.trend[0]).toEqual({ date: '2026-12-27', created: 0, completed: 0 })
    expect(result.trend[5]).toEqual({ date: '2027-01-01', created: 2, completed: 0 })
    expect(result.trend[6]).toEqual({ date: '2027-01-02', created: 1, completed: 1 })
    expect(result.timezone).toBe('Asia/Shanghai')
    expect(result.trendDays).toBe(7)
    expect(result.projects).toEqual({
      total: 2,
      active: 1,
      top: [{ projectId: 'p1', name: '项目一', openTaskCount: 1, totalTaskCount: 3 }],
    })
    // 无截止时间的行被过滤，dueAt 转为 UTC ISO 字符串
    expect(result.upcoming).toEqual([
      {
        id: 't1',
        title: '逾期任务',
        status: 'todo',
        priority: 'urgent',
        dueAt: '2027-01-01T04:00:00.000Z',
        projectId: null,
        projectName: null,
      },
    ])
  })

  it('没有任何任务时完成率为 0，趋势仍按天数补零', async () => {
    const { service, repository } = setup()
    repository.getSummary.mockResolvedValue({
      today: '2027-01-02',
      totalTasks: 0,
      todo: 0,
      inProgress: 0,
      completed: 0,
      overdue: 0,
      dueToday: 0,
      dueNext7Days: 0,
      assignedToMe: 0,
    })
    repository.getStatusPriorityMatrix.mockResolvedValue([])
    repository.countCreatedByDay.mockResolvedValue([])
    repository.countCompletedByDay.mockResolvedValue([])
    repository.getProjectCounts.mockResolvedValue({ total: 0, active: 0 })
    repository.getTopProjectsByOpenTasks.mockResolvedValue([])
    repository.getUpcomingTasks.mockResolvedValue([])

    const result = await service.getOverview('u1', { timezone: 'UTC', trendDays: 14 })

    expect(result.summary.completionRate).toBe(0)
    expect(result.trend).toHaveLength(14)
    expect(result.trend.every((point) => point.created === 0 && point.completed === 0)).toBe(true)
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
})

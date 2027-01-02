import { fileURLToPath } from 'node:url'
import { createDatabase, schema } from '@repo/db'
import { sql } from 'drizzle-orm'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { DashboardRepository } from '../../src/modules/dashboard/dashboard.repository.js'
import { DashboardService } from '../../src/modules/dashboard/dashboard.service.js'
import {
  createDashboardCacheStub,
  dropScopedTestDatabase,
  loadScopedTestDatabaseUrl,
  recreateScopedTestDatabase,
} from './helpers.js'

const databaseUrl = loadScopedTestDatabaseUrl('dashboard')
const { db, pool } = createDatabase(databaseUrl)
const service = new DashboardService(new DashboardRepository(db), createDashboardCacheStub())

const TZ = 'Asia/Shanghai'
const MS_PER_DAY = 86_400_000

/** 指定时区下当前本地日期 YYYY-MM-DD */
function localToday(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** 时区 TZ 下相对今天偏移 offset 天的本地中午对应的 UTC 时间 */
function localNoon(offsetDays: number): Date {
  const [year, month, day] = localToday(TZ).split('-').map(Number) as [number, number, number]
  const target = new Date(Date.UTC(year, month - 1, day + offsetDays, 4, 0, 0))
  return target
}

/** 时区 TZ 下相对今天偏移 offset 天的本地最后时刻，保证「今天到期」的任务不会因当前时刻已过而变成逾期 */
function localEndOfDay(offsetDays: number): Date {
  const [year, month, day] = localToday(TZ).split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(year, month - 1, day + offsetDays, 15, 59, 59, 999))
}

function localDateLabel(offsetDays: number): string {
  const now = new Date()
  return localToday(TZ, new Date(now.getTime() + offsetDays * MS_PER_DAY))
}

beforeAll(async () => {
  await recreateScopedTestDatabase(databaseUrl)
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../../../packages/db/drizzle', import.meta.url)),
  })
})

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE TABLE "project_member", "project", "task", "user" RESTART IDENTITY CASCADE`,
  )
  await db.insert(schema.user).values([
    { id: 'u1', name: 'User 1', email: 'u1@example.com' },
    { id: 'u2', name: 'User 2', email: 'u2@example.com' },
  ])
  await db.insert(schema.project).values([
    { id: 'p1', ownerId: 'u2', name: '项目一' },
    { id: 'p2', ownerId: 'u2', name: '项目二' },
  ])
  await db.insert(schema.projectMember).values([
    { projectId: 'p1', userId: 'u1', role: 'member' },
    { projectId: 'p1', userId: 'u2', role: 'owner' },
    { projectId: 'p2', userId: 'u2', role: 'owner' },
  ])
  await db.insert(schema.task).values([
    // u1 的个人任务
    {
      id: 't1',
      userId: 'u1',
      title: '明天到期',
      status: 'todo',
      priority: 'low',
      dueAt: localNoon(1),
      createdAt: localNoon(-2),
    },
    {
      id: 't2',
      userId: 'u1',
      title: '今天到期',
      status: 'in_progress',
      priority: 'high',
      dueAt: localEndOfDay(0),
      createdAt: localNoon(-1),
    },
    {
      id: 't3',
      userId: 'u1',
      title: '已完成',
      status: 'completed',
      priority: 'urgent',
      dueAt: localNoon(-1),
      completedAt: localNoon(0),
      createdAt: localNoon(-5),
    },
    {
      id: 't4',
      userId: 'u1',
      title: '已逾期',
      status: 'todo',
      priority: 'urgent',
      dueAt: localNoon(-1),
      createdAt: localNoon(-3),
    },
    // p1 项目任务（u1 是成员）
    {
      id: 't5',
      userId: 'u2',
      projectId: 'p1',
      assigneeId: 'u1',
      title: '项目任务-分配给我',
      status: 'todo',
      priority: 'medium',
      dueAt: localNoon(3),
      createdAt: localNoon(0),
    },
    {
      id: 't6',
      userId: 'u2',
      projectId: 'p1',
      title: '项目任务-未分配',
      status: 'todo',
      priority: 'high',
      dueAt: null,
      createdAt: localNoon(-1),
    },
    {
      id: 't7',
      userId: 'u2',
      projectId: 'p1',
      title: '项目任务-已完成',
      status: 'completed',
      priority: 'low',
      completedAt: localNoon(-1),
      createdAt: localNoon(-4),
    },
    // p2 项目任务（u1 不是成员，对 u1 不可见）
    {
      id: 't8',
      userId: 'u2',
      projectId: 'p2',
      title: '不可见项目任务',
      status: 'todo',
      priority: 'urgent',
      dueAt: localNoon(2),
      createdAt: localNoon(0),
    },
  ])
})

afterAll(async () => {
  await pool.end()
  await dropScopedTestDatabase(databaseUrl)
})

describe('DashboardService 分接口集成', () => {
  it('汇总只统计当前用户可见任务并正确计算逾期/今日/7 天内到期', async () => {
    const summaryResult = await service.getSummary('u1', { timezone: TZ })

    expect(summaryResult.summary).toEqual({
      totalTasks: 7,
      todo: 4,
      inProgress: 1,
      completed: 2,
      completionRate: 29,
      overdue: 1,
      dueToday: 1,
      dueNext7Days: 3,
      assignedToMe: 1,
    })

    expect(summaryResult.statusBreakdown).toEqual([
      { status: 'todo', count: 4 },
      { status: 'in_progress', count: 1 },
      { status: 'completed', count: 2 },
    ])
    // 仅未完成任务：t1 low / t2 high / t4 urgent / t5 medium / t6 high
    expect(summaryResult.priorityBreakdown).toEqual([
      { priority: 'low', count: 1 },
      { priority: 'medium', count: 1 },
      { priority: 'high', count: 2 },
      { priority: 'urgent', count: 1 },
    ])

    const projectsResult = await service.getProjects('u1')
    expect(projectsResult).toEqual({
      total: 1,
      active: 1,
      top: [{ projectId: 'p1', name: '项目一', openTaskCount: 2, totalTaskCount: 3 }],
    })
  })

  it('即将到期列表按截止时间升序，逾期在前且带项目名，最多 6 条', async () => {
    const { upcoming } = await service.getUpcoming('u1')

    expect(upcoming.map((task) => task.id)).toEqual(['t4', 't2', 't1', 't5'])
    expect(upcoming[0]).toMatchObject({
      id: 't4',
      status: 'todo',
      priority: 'urgent',
      projectId: null,
      projectName: null,
    })
    expect(upcoming[3]).toMatchObject({
      id: 't5',
      title: '项目任务-分配给我',
      projectId: 'p1',
      projectName: '项目一',
    })
    expect(upcoming[0]?.dueAt).toBe(localNoon(-1).toISOString())
  })

  it('趋势按本地日期补零，包含每日新建与完成数量', async () => {
    const { trend } = await service.getTrends('u1', { timezone: TZ, trendDays: 7 })

    expect(trend).toHaveLength(7)
    expect(trend.map((point) => point.date)).toEqual(
      Array.from({ length: 7 }, (_, index) => localDateLabel(index - 6)),
    )
    const byDate = new Map(trend.map((point) => [point.date, point]))
    // 今天新建：t5；今天完成：t3
    expect(byDate.get(localToday(TZ))).toEqual({
      date: localToday(TZ),
      created: 1,
      completed: 1,
    })
    // 昨天新建：t2、t6；昨天完成：t7（t8 属于不可见项目不计入）
    expect(byDate.get(localDateLabel(-1))).toEqual({
      date: localDateLabel(-1),
      created: 2,
      completed: 1,
    })
    // 更早日期无新建/完成
    expect(byDate.get(localDateLabel(-6))).toEqual({
      date: localDateLabel(-6),
      created: 0,
      completed: 0,
    })
  })

  it('不同用户按自己的可见范围统计，互不串数据', async () => {
    // u2 可见：p1 的 t5/t6/t7 + p2 的 t8（看不到 u1 的个人任务）
    const summaryResult = await service.getSummary('u2', { timezone: TZ })
    expect(summaryResult.summary).toMatchObject({
      totalTasks: 4,
      todo: 3,
      inProgress: 0,
      completed: 1,
      completionRate: 25,
    })
    const { upcoming } = await service.getUpcoming('u2')
    expect(upcoming.map((task) => task.id)).toEqual(['t8', 't5'])
    const projectsResult = await service.getProjects('u2')
    expect(projectsResult.total).toBe(2)
    expect(projectsResult.top.map((item) => item.projectId)).toEqual(['p1', 'p2'])
  })

  it('趋势日期按请求时区对齐并支持自定义天数', async () => {
    const result = await service.getTrends('u1', {
      timezone: 'Pacific/Kiritimati',
      trendDays: 14,
    })

    expect(result.trend).toHaveLength(14)
    expect(result.timezone).toBe('Pacific/Kiritimati')
    expect(result.trend[13]?.date).toBe(localToday('Pacific/Kiritimati'))
  })

  it('即将到期最多返回 6 条', async () => {
    await db.insert(schema.task).values(
      Array.from({ length: 5 }, (_, index) => ({
        id: `extra-${index}`,
        userId: 'u1',
        title: `额外任务 ${index}`,
        status: 'todo' as const,
        priority: 'low' as const,
        dueAt: localNoon(index + 4),
      })),
    )

    const { upcoming } = await service.getUpcoming('u1')

    expect(upcoming).toHaveLength(6)
    expect(upcoming.map((task) => task.id)).toEqual(['t4', 't2', 't1', 't5', 'extra-0', 'extra-1'])
  })
})

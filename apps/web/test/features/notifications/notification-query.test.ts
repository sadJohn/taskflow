import type { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import {
  collectNotificationPages,
  DEFAULT_NOTIFICATION_LIST_QUERY,
  NOTIFICATION_PAGE_SIZE,
  resetNotificationListQueries,
  resolveNotificationRefetchInterval,
} from '@/features/notifications/notification-query'

const dto = (id: string) => ({
  id,
  type: 'task_assigned' as const,
  taskId: null,
  data: { title: '任务' },
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
})

describe('notification query defaults', () => {
  it('默认每页 10 条、仅看全部', () => {
    expect(NOTIFICATION_PAGE_SIZE).toBe(10)
    expect(DEFAULT_NOTIFICATION_LIST_QUERY).toEqual({
      pageSize: 10,
      unreadOnly: false,
    })
  })
})

describe('resolveNotificationRefetchInterval', () => {
  it('已连接时停止轮询，否则保留 30s 轮询', () => {
    expect(resolveNotificationRefetchInterval(true)).toBe(false)
    expect(resolveNotificationRefetchInterval(false)).toBe(30_000)
  })
})

describe('collectNotificationPages', () => {
  it('按页顺序合并并按 id 去重', () => {
    const pages = [
      { items: [dto('n3'), dto('n2')], nextCursor: 'cursor-2' },
      { items: [dto('n2'), dto('n1')], nextCursor: null },
    ]
    expect(collectNotificationPages(pages).map((item) => item.id)).toEqual(['n3', 'n2', 'n1'])
  })

  it('未加载时返回空数组', () => {
    expect(collectNotificationPages(undefined)).toEqual([])
  })
})

describe('resetNotificationListQueries', () => {
  it('重置列表查询到第一页并刷新未读数', async () => {
    const queryClient = {
      resetQueries: vi.fn().mockResolvedValue(undefined),
      invalidateQueries: vi.fn().mockResolvedValue(undefined),
    } as unknown as QueryClient

    await resetNotificationListQueries(queryClient)

    expect(queryClient.resetQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'list'],
    })
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['notifications', 'unreadCount'],
    })
  })
})

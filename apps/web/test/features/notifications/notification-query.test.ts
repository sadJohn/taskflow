import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NOTIFICATION_LIST_QUERY,
  NOTIFICATION_PAGE_SIZE,
} from '@/features/notifications/notification-query'

describe('notification query defaults', () => {
  it('默认第一页、每页 10 条、仅看全部', () => {
    expect(NOTIFICATION_PAGE_SIZE).toBe(10)
    expect(DEFAULT_NOTIFICATION_LIST_QUERY).toEqual({
      page: 1,
      pageSize: 10,
      unreadOnly: false,
    })
  })
})

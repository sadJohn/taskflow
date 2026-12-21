import { describe, expect, it } from 'vitest'
import { PRIVATE_QUERY_KEYS } from '@/features/auth/auth-hooks'

describe('PRIVATE_QUERY_KEYS', () => {
  it('退出登录时清理通知与项目等私有查询缓存', () => {
    expect(PRIVATE_QUERY_KEYS).toContainEqual(['notifications'])
    expect(PRIVATE_QUERY_KEYS).toContainEqual(['projects'])
  })
})

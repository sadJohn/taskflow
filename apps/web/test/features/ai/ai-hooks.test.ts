import { describe, expect, it } from 'vitest'
import { AI_CONVERSATION_LIST_QUERY, aiKeys } from '@/features/ai/ai-hooks'
import { PRIVATE_QUERY_KEYS } from '@/features/auth/auth-hooks'

describe('AI 查询 Key 与常量', () => {
  it('会话列表查询 Key 以 ai 命名空间开头', () => {
    expect(aiKeys.conversationList({ page: 1, pageSize: 50 })[0]).toBe('ai')
    expect(aiKeys.messages('c1')).toEqual(['ai', 'messages', 'c1'])
  })

  it('默认会话列表查询参数为第 1 页 50 条', () => {
    expect(AI_CONVERSATION_LIST_QUERY).toEqual({ page: 1, pageSize: 50 })
  })

  it('ai 查询 Key 已注册为用户私有缓存', () => {
    expect(PRIVATE_QUERY_KEYS).toContainEqual(['ai'])
  })
})

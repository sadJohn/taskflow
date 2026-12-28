import { describe, expect, it } from 'vitest'
import {
  AI_CHAT_MESSAGE_MAX_LENGTH,
  AI_CONVERSATION_TITLE_MAX_LENGTH,
  AI_EMBEDDING_DIMENSIONS,
  AI_SUPPORT_HISTORY_MAX_ITEMS,
  aiChatRequestSchema,
  aiSupportChatRequestSchema,
} from '../../src/schemas/ai.js'

const message = { role: 'user' as const, content: '你好' }

describe('AI 共享契约', () => {
  it('嵌入维度与标题上限固定为规格值', () => {
    expect(AI_EMBEDDING_DIMENSIONS).toBe(1536)
    expect(AI_CONVERSATION_TITLE_MAX_LENGTH).toBe(40)
  })

  it('aiChatRequestSchema 裁剪空白并校验长度', () => {
    expect(aiChatRequestSchema.parse({ message: '  本周到期任务  ' })).toEqual({
      message: '本周到期任务',
    })
    expect(aiChatRequestSchema.safeParse({ message: '   ' }).success).toBe(false)
    expect(
      aiChatRequestSchema.safeParse({ message: 'a'.repeat(AI_CHAT_MESSAGE_MAX_LENGTH + 1) })
        .success,
    ).toBe(false)
    expect(
      aiChatRequestSchema.parse({ message: 'hi', conversationId: 'c1', timezone: 'Asia/Shanghai' }),
    ).toEqual({ message: 'hi', conversationId: 'c1', timezone: 'Asia/Shanghai' })
  })

  it('aiSupportChatRequestSchema 默认空历史并限制最近 10 条', () => {
    expect(aiSupportChatRequestSchema.parse({ message: '怎么创建项目？' })).toEqual({
      message: '怎么创建项目？',
      history: [],
    })
    const full = Array.from({ length: AI_SUPPORT_HISTORY_MAX_ITEMS }, () => message)
    expect(aiSupportChatRequestSchema.safeParse({ message: 'hi', history: full }).success).toBe(
      true,
    )
    expect(
      aiSupportChatRequestSchema.safeParse({ message: 'hi', history: [...full, message] }).success,
    ).toBe(false)
    expect(
      aiSupportChatRequestSchema.safeParse({
        message: 'hi',
        history: [{ role: 'system', content: 'x' }],
      }).success,
    ).toBe(false)
  })
})

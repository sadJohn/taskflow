import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { buildSupportChatRequestPayload } from '@/features/ai/ai-chat'
import { createApiErrorFromResponse } from '@/lib/api-client'

function msg(role: 'user' | 'assistant', text: string, id = `${role}-${text}`): UIMessage {
  return { id, role, parts: [{ type: 'text', text }] }
}

describe('buildSupportChatRequestPayload', () => {
  it('最新用户消息作为 message，其余按顺序作为 history 并携带时区', () => {
    const messages = [msg('user', '提问一'), msg('assistant', '回答一'), msg('user', '提问二')]
    expect(buildSupportChatRequestPayload(messages, 'Asia/Shanghai')).toEqual({
      message: '提问二',
      history: [
        { role: 'user', content: '提问一' },
        { role: 'assistant', content: '回答一' },
      ],
      timezone: 'Asia/Shanghai',
    })
  })

  it('history 仅保留最近 10 条且过滤空内容', () => {
    const messages: UIMessage[] = []
    for (let index = 0; index < 7; index += 1) {
      messages.push(msg('user', `问${index}`, `u${index}`))
      messages.push(msg('assistant', `答${index}`, `a${index}`))
    }
    messages.push(msg('assistant', '   ', 'empty'))
    messages.push(msg('user', '最新问题', 'last'))

    const payload = buildSupportChatRequestPayload(messages)
    expect(payload.message).toBe('最新问题')
    expect(payload.history).toHaveLength(10)
    expect(payload.history[0]).toEqual({ role: 'user', content: '问2' })
    expect(payload.history[9]).toEqual({ role: 'assistant', content: '答6' })
    expect(payload).not.toHaveProperty('timezone')
  })

  it('没有用户消息时 message 为空串且 history 为空', () => {
    expect(buildSupportChatRequestPayload([msg('assistant', '你好')]).message).toBe('')
  })

  it('将后端 ApiResponse 错误解析为带 code 与 message 的 ApiError', () => {
    const error = createApiErrorFromResponse(
      503,
      {
        code: 'AI_UNAVAILABLE',
        messageKey: 'ai.error.unavailable',
        message: 'AI 服务未配置或暂不可用',
        data: null,
        timestamp: 1,
      },
      'req-1',
    )
    expect(error.code).toBe('AI_UNAVAILABLE')
    expect(error.messageKey).toBe('ai.error.unavailable')
    expect(error.message).toBe('AI 服务未配置或暂不可用')
    expect(error.status).toBe(503)
    expect(error.requestId).toBe('req-1')
  })
})

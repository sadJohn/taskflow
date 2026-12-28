import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  buildChatRequestPayload,
  formatConversationTime,
  getToolLabelKey,
  getToolPartView,
  getUIMessageText,
  isAiUnavailableError,
  mapAiMessagesToUIMessages,
  parseAiConversationSearch,
  shouldSubmitOnKeyDown,
} from '@/features/ai/ai-chat'
import { ApiError } from '@/lib/api-error'

function userMessage(text: string): UIMessage {
  return { id: `u-${text}`, role: 'user', parts: [{ type: 'text', text }] }
}

describe('AI 聊天纯函数', () => {
  it('请求体裁剪只保留最新用户文本、会话 ID 与时区', () => {
    const messages = [
      userMessage('第一句'),
      {
        ...userMessage('第二句'),
        parts: [
          { type: 'text', text: ' 第二句 ' },
          { type: 'text', text: '补充' },
        ] as UIMessage['parts'],
      },
    ]
    expect(
      buildChatRequestPayload({ messages, conversationId: 'c1', timezone: 'Asia/Shanghai' }),
    ).toEqual({
      message: '第二句 补充',
      conversationId: 'c1',
      timezone: 'Asia/Shanghai',
    })
    expect(buildChatRequestPayload({ messages, conversationId: null, timezone: '' })).toEqual({
      message: '第二句 补充',
    })
    expect(getUIMessageText(messages[0] as UIMessage)).toBe('第一句')
  })

  it('工具 parts 状态映射覆盖静态/动态工具与错误状态', () => {
    expect(getToolPartView({ type: 'tool-list_tasks', state: 'input-streaming' })).toEqual({
      toolName: 'list_tasks',
      status: 'loading',
    })
    expect(getToolPartView({ type: 'tool-list_tasks', state: 'output-available' })).toEqual({
      toolName: 'list_tasks',
      status: 'done',
    })
    expect(getToolPartView({ type: 'tool-get_task', state: 'output-error' })).toEqual({
      toolName: 'get_task',
      status: 'error',
    })
    expect(
      getToolPartView({ type: 'dynamic-tool', toolName: 'get_project', state: 'input-available' }),
    ).toEqual({
      toolName: 'get_project',
      status: 'loading',
    })
    expect(getToolPartView({ type: 'text', text: 'hi' })).toBeNull()
    expect(getToolPartView(null)).toBeNull()
  })

  it('工具名称映射到固定 i18n Key，未知工具降级', () => {
    expect(getToolLabelKey('list_tasks')).toBe('ai.message.tool.list_tasks')
    expect(getToolLabelKey('unknown_tool')).toBe('ai.message.tool.unknown')
  })

  it('会话消息映射为仅含文本 parts 的 UIMessage', () => {
    const ui = mapAiMessagesToUIMessages([
      {
        id: 'm1',
        conversationId: 'c1',
        role: 'user',
        content: '你好',
        createdAt: '2026-12-28T00:00:00.000Z',
      },
      {
        id: 'm2',
        conversationId: 'c1',
        role: 'assistant',
        content: '你好！',
        createdAt: '2026-12-28T00:00:01.000Z',
      },
    ])
    expect(ui).toEqual([
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: '你好' }] },
      { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: '你好！' }] },
    ])
  })

  it('识别 AI 不可用错误并处理键盘发送规则', () => {
    expect(
      isAiUnavailableError(
        new ApiError({ code: 'AI_UNAVAILABLE', message: '不可用', status: 503 }),
      ),
    ).toBe(true)
    expect(
      isAiUnavailableError(new ApiError({ code: 'NOT_FOUND', message: '不存在', status: 404 })),
    ).toBe(false)
    expect(isAiUnavailableError(new Error('network'))).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: false, isComposing: false })).toBe(true)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: true, isComposing: false })).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false)
    expect(shouldSubmitOnKeyDown({ key: 'a', shiftKey: false, isComposing: false })).toBe(false)
  })

  it('相对时间短期显示刚刚，并按分钟/小时/天格式化', () => {
    const now = new Date('2026-12-28T12:00:00.000Z')
    expect(formatConversationTime('2026-12-28T11:59:30.000Z', now, 'en-US')).toBe('now')
    expect(formatConversationTime('2026-12-28T11:55:00.000Z', now, 'en-US')).toBe('5 minutes ago')
    expect(formatConversationTime('2026-12-28T10:00:00.000Z', now, 'en-US')).toBe('2 hours ago')
    expect(formatConversationTime('2026-12-26T12:00:00.000Z', now, 'en-US')).toBe('2 days ago')
  })

  it('解析 ?c= 会话搜索参数', () => {
    expect(parseAiConversationSearch({ c: ' conv-1 ' })).toEqual({ c: 'conv-1' })
    expect(parseAiConversationSearch({ c: '' })).toEqual({})
    expect(parseAiConversationSearch({ c: ['a'] })).toEqual({})
    expect(parseAiConversationSearch({})).toEqual({})
  })
})

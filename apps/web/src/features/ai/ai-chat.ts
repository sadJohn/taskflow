import { useChat } from '@ai-sdk/react'
import {
  AI_CONVERSATION_ID_HEADER,
  AI_SUPPORT_HISTORY_MAX_ITEMS,
  type AiMessageDto,
  type AiSupportChatRequest,
  ErrorCode,
} from '@repo/shared'
import { type ChatStatus, DefaultChatTransport, type UIMessage } from 'ai'
import { useRef } from 'react'
import { getCurrentLanguage } from '@/i18n'
import { createApiErrorFromResponse } from '@/lib/api-client'
import { ApiError } from '@/lib/api-error'
import { env } from '@/lib/env'
import { listMessages } from './ai-api'

export function getUIMessageText(message: UIMessage): string {
  let text = ''
  for (const part of message.parts) {
    if (part.type === 'text') text += part.text
  }
  return text
}

export interface ChatRequestPayload {
  message: string
  conversationId?: string
  timezone?: string
}

export function buildChatRequestPayload(input: {
  messages: UIMessage[]
  conversationId?: string | null
  timezone?: string
}): ChatRequestPayload {
  // 登录对话只发最新一条用户文本，历史上下文由服务端从数据库加载
  const lastUserMessage = [...input.messages].reverse().find((message) => message.role === 'user')
  const payload: ChatRequestPayload = {
    message: lastUserMessage ? getUIMessageText(lastUserMessage).trim() : '',
  }
  const conversationId = input.conversationId?.trim()
  if (conversationId) payload.conversationId = conversationId
  const timezone = input.timezone?.trim()
  if (timezone) payload.timezone = timezone
  return payload
}

export function buildSupportChatRequestPayload(
  messages: UIMessage[],
  timezone?: string,
): AiSupportChatRequest {
  // 游客对话无服务端持久化，需携带最近若干轮历史供模型理解上下文
  let lastUserIndex = -1
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      lastUserIndex = index
      break
    }
  }
  const lastUserMessage = lastUserIndex >= 0 ? messages[lastUserIndex] : undefined
  const payload: AiSupportChatRequest = {
    message: lastUserMessage ? getUIMessageText(lastUserMessage).trim() : '',
    history:
      lastUserIndex > 0
        ? messages
            .slice(0, lastUserIndex)
            .flatMap((message) => {
              if (message.role !== 'user' && message.role !== 'assistant') return []
              const content = getUIMessageText(message).trim()
              return content ? [{ role: message.role, content }] : []
            })
            .slice(-AI_SUPPORT_HISTORY_MAX_ITEMS)
        : [],
  }
  const trimmedTimezone = timezone?.trim()
  if (trimmedTimezone) payload.timezone = trimmedTimezone
  return payload
}

export function resolveBrowserTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

export function mapAiMessagesToUIMessages(items: readonly AiMessageDto[]): UIMessage[] {
  return items.map((item) => ({
    id: item.id,
    role: item.role,
    parts: [{ type: 'text' as const, text: item.content }],
  }))
}

export interface ToolPartView {
  toolName: string
  status: 'loading' | 'done' | 'error'
}

export function getToolPartView(part: unknown): ToolPartView | null {
  if (typeof part !== 'object' || part === null) return null
  const record = part as Record<string, unknown>
  const type = record.type
  if (typeof type !== 'string') return null

  let toolName: unknown
  if (type === 'dynamic-tool') {
    toolName = record.toolName
  } else if (type.startsWith('tool-')) {
    toolName = type.slice('tool-'.length)
  } else {
    return null
  }
  if (typeof toolName !== 'string' || toolName.length === 0) return null

  const state = record.state
  if (state === 'input-streaming' || state === 'input-available') {
    return { toolName, status: 'loading' }
  }
  if (state === 'output-available') return { toolName, status: 'done' }
  if (state === 'output-error') return { toolName, status: 'error' }
  return null
}

export function getToolLabelKey(
  toolName: string,
):
  | 'ai.message.tool.list_projects'
  | 'ai.message.tool.get_project'
  | 'ai.message.tool.list_tasks'
  | 'ai.message.tool.get_task'
  | 'ai.message.tool.unknown' {
  switch (toolName) {
    case 'list_projects':
    case 'get_project':
    case 'list_tasks':
    case 'get_task':
      return `ai.message.tool.${toolName}`
    default:
      return 'ai.message.tool.unknown'
  }
}

export function isAiUnavailableError(error: unknown): boolean {
  return error instanceof ApiError && error.code === ErrorCode.AiUnavailable
}

export function shouldSubmitOnKeyDown(
  event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'isComposing'>,
): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing
}

export function formatConversationTime(iso: string, now: Date = new Date(), locale = 'zh-CN') {
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const diffMs = now.getTime() - new Date(iso).getTime()
  if (Math.abs(diffMs) < 60_000) return formatter.format(0, 'second')

  const minutes = Math.round(diffMs / 60_000)
  if (Math.abs(minutes) < 60) return formatter.format(-minutes, 'minute')

  const hours = Math.round(diffMs / 3_600_000)
  if (Math.abs(hours) < 24) return formatter.format(-hours, 'hour')

  const days = Math.round(diffMs / 86_400_000)
  return formatter.format(-days, 'day')
}

export function parseAiConversationSearch(search: Record<string, unknown>): { c?: string } {
  const c = search.c
  if (typeof c !== 'string') return {}
  const trimmed = c.trim()
  return trimmed ? { c: trimmed } : {}
}

async function readErrorBody(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

export function createAssistantTransport(
  getConversationId: () => string | null,
  onResponse?: (response: Response) => void,
): DefaultChatTransport<UIMessage> {
  return new DefaultChatTransport<UIMessage>({
    api: `${env.apiBaseUrl}/api/ai/chat`,
    credentials: 'include',
    headers: () => ({ 'Accept-Language': getCurrentLanguage() }),
    fetch: async (input, init) => {
      const response = await fetch(input, init)
      if (!response.ok) {
        const body = await readErrorBody(response)
        throw createApiErrorFromResponse(
          response.status,
          body,
          response.headers.get('x-request-id') ?? undefined,
        )
      }
      onResponse?.(response)
      return response
    },
    prepareSendMessagesRequest: ({ messages }) => ({
      body: buildChatRequestPayload({
        messages,
        conversationId: getConversationId(),
        timezone: resolveBrowserTimezone(),
      }),
    }),
  })
}

export function createSupportTransport(): DefaultChatTransport<UIMessage> {
  return new DefaultChatTransport<UIMessage>({
    api: `${env.apiBaseUrl}/api/ai/support/chat`,
    credentials: 'include',
    headers: () => ({ 'Accept-Language': getCurrentLanguage() }),
    fetch: async (input, init) => {
      const response = await fetch(input, init)
      if (!response.ok) {
        const body = await readErrorBody(response)
        throw createApiErrorFromResponse(
          response.status,
          body,
          response.headers.get('x-request-id') ?? undefined,
        )
      }
      return response
    },
    prepareSendMessagesRequest: ({ messages }) => ({
      body: buildSupportChatRequestPayload(messages, resolveBrowserTimezone()),
    }),
  })
}

export interface UseSupportChatOptions {
  onError?: (error: unknown) => void
}

export interface UseSupportChatResult {
  messages: UIMessage[]
  status: ChatStatus
  error: unknown
  sendMessage: (text: string) => void
  stop: () => void
}

export function useSupportChat(options?: UseSupportChatOptions): UseSupportChatResult {
  const optionsRef = useRef({ onError: options?.onError })
  optionsRef.current = { onError: options?.onError }

  // transport 只创建一次，避免重新渲染中断当前流
  const transportRef = useRef<DefaultChatTransport<UIMessage> | null>(null)
  if (transportRef.current === null) {
    transportRef.current = createSupportTransport()
  }

  const chat = useChat({
    transport: transportRef.current,
    onError: (error) => {
      optionsRef.current.onError?.(error)
    },
  })

  return {
    messages: chat.messages,
    status: chat.status,
    error: chat.error,
    sendMessage: (text: string) => {
      void chat.sendMessage({ text })
    },
    stop: () => {
      void chat.stop()
    },
  }
}

export interface UseAssistantChatOptions {
  conversationId: string | null
  onConversationIdChange: (id: string) => void
  onConversationsChange?: () => void | Promise<void>
  onError?: (error: unknown) => void
}

export interface UseAssistantChatResult {
  messages: UIMessage[]
  status: ChatStatus
  error: unknown
  sendMessage: (text: string) => void
  stop: () => void
  setMessages: (messages: UIMessage[]) => void
  reset: () => void
}

export function useAssistantChat(options: UseAssistantChatOptions): UseAssistantChatResult {
  const conversationIdRef = useRef(options.conversationId)
  conversationIdRef.current = options.conversationId
  const callbacksRef = useRef({
    onConversationIdChange: options.onConversationIdChange,
    onConversationsChange: options.onConversationsChange,
    onError: options.onError,
  })
  callbacksRef.current = {
    onConversationIdChange: options.onConversationIdChange,
    onConversationsChange: options.onConversationsChange,
    onError: options.onError,
  }

  // transport 只创建一次，通过 ref 读取最新会话 ID 与回调，避免重新挂载中断当前流
  const transportRef = useRef<DefaultChatTransport<UIMessage> | null>(null)
  if (transportRef.current === null) {
    transportRef.current = createAssistantTransport(
      () => conversationIdRef.current,
      (response) => {
        const id = response.headers.get(AI_CONVERSATION_ID_HEADER)
        if (id && id !== conversationIdRef.current) {
          conversationIdRef.current = id
          callbacksRef.current.onConversationIdChange(id)
        }
      },
    )
  }

  const setMessagesRef = useRef<(messages: UIMessage[]) => void>(() => {})
  const calibrateRef = useRef<() => Promise<void>>(async () => {})

  const chat = useChat({
    transport: transportRef.current,
    onFinish: () => {
      void calibrateRef.current().then(() => callbacksRef.current.onConversationsChange?.())
    },
    onError: (error) => {
      callbacksRef.current.onError?.(error)
      void calibrateRef.current()
    },
  })

  setMessagesRef.current = chat.setMessages
  calibrateRef.current = async () => {
    const id = conversationIdRef.current
    if (!id) return
    try {
      const result = await listMessages(id)
      if (conversationIdRef.current === id) {
        setMessagesRef.current(mapAiMessagesToUIMessages(result.items))
      }
    } catch {
      // 校准失败时保留已有消息，避免错误处理链路二次抛错
    }
  }

  return {
    messages: chat.messages,
    status: chat.status,
    error: chat.error,
    sendMessage: (text: string) => {
      void chat.sendMessage({ text })
    },
    stop: () => {
      void chat.stop()
    },
    setMessages: chat.setMessages,
    reset: () => {
      chat.setMessages([])
    },
  }
}

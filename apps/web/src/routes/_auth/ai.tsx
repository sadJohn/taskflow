import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { Plus, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  isAiUnavailableError,
  mapAiMessagesToUIMessages,
  parseAiConversationSearch,
  useAssistantChat,
} from '@/features/ai/ai-chat'
import {
  AI_CONVERSATION_LIST_QUERY,
  aiKeys,
  useConversationList,
  useConversationMessages,
} from '@/features/ai/ai-hooks'
import { ChatPanel } from '@/features/ai/components/chat-panel'
import { ConversationSidebar } from '@/features/ai/components/conversation-sidebar'
import { ApiError } from '@/lib/api-error'
import { toastError } from '@/lib/utils'

export const Route = createFileRoute('/_auth/ai')({
  validateSearch: (search) => parseAiConversationSearch(search),
  component: AiAssistantPage,
})

const EXAMPLE_KEYS = [
  'ai.empty.examples.dueThisWeek',
  'ai.empty.examples.activeProjects',
  'ai.empty.examples.taskOverview',
  'ai.empty.examples.howToUse',
] as const

function AiAssistantPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const search = Route.useSearch()
  const conversationId = search.c ?? null

  const [draft, setDraft] = useState('')
  const lastSentRef = useRef('')
  const [noticeVisible, setNoticeVisible] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  // 记录当前本地消息所属的会话 id，避免新会话首次发送后历史查询的旧快照覆盖流式结果
  const localMessagesConversationRef = useRef<string | null>(null)

  const conversationsQuery = useConversationList(AI_CONVERSATION_LIST_QUERY)
  const messagesQuery = useConversationMessages(conversationId)

  const conversations = conversationsQuery.data?.items ?? []
  const activeConversation = conversations.find((item) => item.id === conversationId) ?? null

  const handleConversationIdChange = (id: string) => {
    localMessagesConversationRef.current = id
    void navigate({ to: '/ai', search: { c: id }, replace: true })
    void queryClient.invalidateQueries({ queryKey: aiKeys.conversations() })
  }

  const handleConversationsChange = () => {
    void queryClient.invalidateQueries({ queryKey: aiKeys.conversations() })
  }

  const handleChatError = (error: unknown) => {
    toastError(error)
    setErrorText(error instanceof ApiError ? error.message : t('ai.message.error'))
    if (isAiUnavailableError(error)) {
      setUnavailable(true)
      setNoticeVisible(true)
    }
    // 请求失败时把已发送的草稿恢复到输入区，避免用户输入丢失
    setDraft((current) => (current === '' ? lastSentRef.current : current))
  }

  const { messages, status, sendMessage, stop, setMessages } = useAssistantChat({
    conversationId,
    onConversationIdChange: handleConversationIdChange,
    onConversationsChange: handleConversationsChange,
    onError: handleChatError,
  })

  useEffect(() => {
    if (conversationId === null) return
    // 生成中不用历史查询结果覆盖正在流式输出的消息
    if (status !== 'ready') return
    // 本地消息已属于当前会话（本轮聊天产生或已注入过历史）时不再重复注入
    if (localMessagesConversationRef.current === conversationId) return
    const items = messagesQuery.data?.items
    if (!items) return
    localMessagesConversationRef.current = conversationId
    setMessages(mapAiMessagesToUIMessages(items))
  }, [conversationId, status, messagesQuery.data, setMessages])

  const sendText = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    lastSentRef.current = text
    setDraft('')
    setErrorText(null)
    sendMessage(text)
  }

  const handleSend = () => {
    sendText(draft)
  }

  const handleNew = () => {
    if (status === 'streaming' || status === 'submitted') stop()
    localMessagesConversationRef.current = null
    setMessages([])
    setErrorText(null)
    void navigate({ to: '/ai', search: {}, replace: true })
  }

  const handleSelect = (id: string) => {
    if (id === conversationId) return
    if (status === 'streaming' || status === 'submitted') stop()
    localMessagesConversationRef.current = null
    setMessages([])
    setErrorText(null)
    // 清掉目标会话缓存，保证切换时先展示 Skeleton 并拉取最新持久化消息
    queryClient.removeQueries({ queryKey: aiKeys.messages(id) })
    void navigate({ to: '/ai', search: { c: id } })
  }

  const isGenerating = status === 'submitted' || status === 'streaming'
  const isHistoryLoading =
    conversationId !== null && messagesQuery.isPending && messages.length === 0
  const loadError =
    conversationId !== null && messagesQuery.isError && messages.length === 0
      ? {
          message:
            messagesQuery.error instanceof ApiError
              ? messagesQuery.error.message
              : t('ai.messages.loadError'),
          onRetry: () => {
            void messagesQuery.refetch()
          },
        }
      : null

  const title = conversationId
    ? t('ai.conversationTitle', { title: activeConversation?.title ?? t('ai.title') })
    : t('ai.title')

  const emptyContent = (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
        <Sparkles className="size-6 text-primary" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{t('ai.empty.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('ai.empty.description')}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {EXAMPLE_KEYS.map((key) => {
          const example = t(key)
          return (
            <Button key={key} variant="outline" size="sm" onClick={() => sendText(example)}>
              {example}
            </Button>
          )
        })}
      </div>
    </div>
  )

  const mobileToolbar = (
    <div className="flex items-center gap-2 md:hidden">
      <Select
        value={conversationId ?? ''}
        onValueChange={(value) => {
          if (value) handleSelect(value)
        }}
      >
        <SelectTrigger aria-label={t('ai.conversations')} className="w-40">
          <SelectValue placeholder={t('ai.mobileSelectPlaceholder')} />
        </SelectTrigger>
        <SelectContent>
          {conversations.map((conversation) => (
            <SelectItem key={conversation.id} value={conversation.id}>
              {conversation.title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('ai.newConversation')}
        onClick={handleNew}
      >
        <Plus className="size-4" />
      </Button>
    </div>
  )

  const notice =
    unavailable && noticeVisible
      ? {
          message: `${t('ai.error.unavailable')} — ${t('ai.error.unavailableHint')}`,
          onDismiss: () => setNoticeVisible(false),
        }
      : null

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-140 overflow-hidden rounded-xl border bg-background">
      <ConversationSidebar
        items={conversations}
        activeId={conversationId}
        isPending={conversationsQuery.isPending}
        isError={conversationsQuery.isError}
        errorMessage={
          conversationsQuery.error instanceof ApiError
            ? conversationsQuery.error.message
            : t('common.internal_error')
        }
        onRetry={() => {
          void conversationsQuery.refetch()
        }}
        onSelect={handleSelect}
        onNew={handleNew}
        onDeleted={handleNew}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatPanel
          title={title}
          toolbar={mobileToolbar}
          messages={messages}
          isGenerating={isGenerating}
          emptyContent={emptyContent}
          isLoading={isHistoryLoading}
          loadError={loadError}
          errorText={errorText}
          notice={notice}
          draft={draft}
          onDraftChange={setDraft}
          onSend={handleSend}
          onStop={stop}
          inputDisabled={isHistoryLoading || loadError !== null}
          placeholder={t('ai.input.placeholder')}
          hint={t('ai.input.hint')}
        />
      </div>
    </div>
  )
}

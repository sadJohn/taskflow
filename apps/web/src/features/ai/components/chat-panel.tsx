import type { UIMessage } from 'ai'
import { ArrowDown, RotateCw, Sparkles, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ChatInput } from './chat-input'
import { ChatMessage, ChatThinkingBubble } from './chat-message'

interface ChatPanelProps {
  title?: ReactNode
  toolbar?: ReactNode
  messages: UIMessage[]
  isGenerating: boolean
  showToolParts?: boolean
  emptyContent: ReactNode
  isLoading?: boolean
  loadError?: { message: string; onRetry: () => void } | null
  errorText?: string | null
  notice?: { message: string; onDismiss: () => void } | null
  draft: string
  onDraftChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  inputDisabled?: boolean
  placeholder: string
  hint: string
}

const NEAR_BOTTOM_THRESHOLD_PX = 80

export function ChatPanel({
  title,
  toolbar,
  messages,
  isGenerating,
  showToolParts = true,
  emptyContent,
  isLoading = false,
  loadError = null,
  errorText = null,
  notice = null,
  draft,
  onDraftChange,
  onSend,
  onStop,
  inputDisabled = false,
  placeholder,
  hint,
}: ChatPanelProps): ReactNode {
  const { t } = useTranslation()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const nearBottomRef = useRef(true)
  const [isNearBottom, setIsNearBottom] = useState(true)

  const firstMessageId = messages[0]?.id ?? ''
  const previousFirstMessageIdRef = useRef(firstMessageId)

  useEffect(() => {
    if (isLoading) return
    const el = scrollRef.current
    if (!el) return
    // 首条消息变化意味着切换了会话/新建对话，重置为跟随底部
    if (previousFirstMessageIdRef.current !== firstMessageId) {
      previousFirstMessageIdRef.current = firstMessageId
      nearBottomRef.current = true
      setIsNearBottom(true)
    }
    const hasScrollableContent = messages.length > 0 || errorText !== null
    if (hasScrollableContent && nearBottomRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [firstMessageId, messages, errorText, isLoading])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_THRESHOLD_PX
    nearBottomRef.current = near
    setIsNearBottom(near)
  }

  const handleScrollToBottom = () => {
    const el = scrollRef.current
    if (!el) return
    nearBottomRef.current = true
    setIsNearBottom(true)
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }

  const hasHeader = title != null || toolbar != null
  const showEmpty = messages.length === 0 && !isLoading && !loadError && !errorText
  const showMessages = !isLoading && !loadError && !showEmpty
  // 提交后首个 chunk 返回前助手消息尚未创建，用等待气泡提供思考中的转圈反馈
  const showPendingThinking =
    isGenerating && (messages.length === 0 || messages[messages.length - 1]?.role === 'user')

  return (
    <div className="flex h-full min-h-0 flex-col">
      {hasHeader ? (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0 flex-1 truncate text-sm font-medium">{title}</div>
          {toolbar ? <div className="flex shrink-0 items-center gap-2">{toolbar}</div> : null}
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} onScroll={handleScroll} className="h-full overflow-y-auto">
          {isLoading ? (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-4">
              <Skeleton className="ml-auto h-10 w-1/2" />
              <Skeleton className="h-16 w-3/4" />
              <Skeleton className="ml-auto h-10 w-2/5" />
            </div>
          ) : loadError ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-3 px-4 py-8 text-center">
              <p className="text-sm text-muted-foreground">{loadError.message}</p>
              <Button variant="outline" size="sm" onClick={loadError.onRetry}>
                <RotateCw className="size-3.5" />
                {t('ai.messages.retry')}
              </Button>
            </div>
          ) : showEmpty ? (
            <div className="flex min-h-full items-center justify-center px-4 py-8">
              {emptyContent}
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4">
              {messages.map((message, index) => (
                <ChatMessage
                  key={message.id}
                  message={message}
                  showToolParts={showToolParts}
                  isStreaming={
                    isGenerating && index === messages.length - 1 && message.role === 'assistant'
                  }
                />
              ))}
              {showPendingThinking ? <ChatThinkingBubble /> : null}
              {errorText ? (
                <div className="flex items-start gap-2">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Sparkles className="size-4 text-primary" aria-hidden="true" />
                  </div>
                  <div className="max-w-[85%] wrap-break-word rounded-2xl rounded-bl-sm border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                    {errorText || t('ai.message.error')}
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
        {!isNearBottom && showMessages ? (
          <Button
            variant="outline"
            size="sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
            onClick={handleScrollToBottom}
          >
            <ArrowDown className="size-3.5" />
            {t('ai.scrollToBottom')}
          </Button>
        ) : null}
      </div>

      <div className="shrink-0 border-t px-4 py-3">
        <div className="mx-auto w-full max-w-3xl space-y-3">
          {notice ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <p className="min-w-0 flex-1 wrap-break-word">{notice.message}</p>
              <button
                type="button"
                onClick={notice.onDismiss}
                aria-label={t('common.close')}
                className="shrink-0 rounded-sm transition-[opacity,transform] duration-200 ease-out hover:opacity-70 motion-safe:hover:scale-110 motion-safe:active:scale-[0.95]"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ) : null}
          <ChatInput
            value={draft}
            onChange={onDraftChange}
            onSend={onSend}
            onStop={onStop}
            isGenerating={isGenerating}
            disabled={inputDisabled}
            placeholder={placeholder}
            hint={hint}
          />
        </div>
      </div>
    </div>
  )
}

import type { UIMessage } from 'ai'
import { AlertCircle, Check, Loader2, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Streamdown } from 'streamdown'
import { cn } from '@/lib/utils'
import { getToolLabelKey, getToolPartView, type ToolPartView } from '../ai-chat'

interface ChatMessageProps {
  message: UIMessage
  /** 助手气泡末尾显示闪烁光标 */
  isStreaming?: boolean
  /** 默认 true；游客客服传 false */
  showToolParts?: boolean
}

const TOOL_STATUS_KEYS = {
  loading: 'ai.message.tool.loading',
  done: 'ai.message.tool.done',
  error: 'ai.message.tool.error',
} as const satisfies Record<ToolPartView['status'], string>

function ToolPartRow({ view }: { view: ToolPartView }) {
  const { t } = useTranslation()
  return (
    <div
      className={cn(
        'flex items-center gap-1.5 text-xs',
        view.status === 'error' ? 'text-destructive' : 'text-muted-foreground',
      )}
    >
      {view.status === 'loading' ? <Loader2 className="size-3.5 animate-spin" /> : null}
      {view.status === 'done' ? (
        <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
      ) : null}
      {view.status === 'error' ? <AlertCircle className="size-3.5" /> : null}
      <span>
        {t(getToolLabelKey(view.toolName))} · {t(TOOL_STATUS_KEYS[view.status])}
      </span>
    </div>
  )
}

function ThinkingIndicator(): ReactNode {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" />
      {t('ai.message.thinking')}
    </div>
  )
}

/** 请求已发出但助手消息尚未创建时的等待气泡（提交/首字返回前） */
export function ChatThinkingBubble(): ReactNode {
  return (
    <div className="flex items-start gap-2">
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
        <Sparkles className="size-4 text-primary" aria-hidden="true" />
      </div>
      <div className="max-w-[85%] wrap-break-word rounded-2xl rounded-bl-sm border bg-card px-3.5 py-2.5">
        <ThinkingIndicator />
      </div>
    </div>
  )
}

export function ChatMessage({
  message,
  isStreaming = false,
  showToolParts = true,
}: ChatMessageProps): ReactNode {
  const isUser = message.role === 'user'

  const contentNodes: ReactNode[] = []
  let hasText = false
  let hasLoadingTool = false

  // 消息 parts 只有追加/原地更新、没有稳定 id，按出现顺序生成 key 可避免流式过程中重建节点
  let partIndex = 0
  for (const part of message.parts) {
    const key = partIndex
    partIndex += 1
    if (part.type === 'text') {
      if (part.text.length > 0) hasText = true
      contentNodes.push(
        <Streamdown
          key={`text-${key}`}
          mode={isStreaming && !isUser ? 'streaming' : 'static'}
          className="text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
        >
          {part.text}
        </Streamdown>,
      )
      continue
    }

    if (!showToolParts) continue
    const view = getToolPartView(part)
    if (view) {
      if (view.status === 'loading') hasLoadingTool = true
      contentNodes.push(<ToolPartRow key={`tool-${key}`} view={view} />)
    }
  }

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] space-y-1.5 wrap-break-word rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-primary-foreground">
          {contentNodes}
        </div>
      </div>
    )
  }

  // 助手尚未输出文本且没有进行中的工具调用时，显示思考转圈（含工具完成后的下一步生成）
  const showThinking = isStreaming && !hasText && !hasLoadingTool

  return (
    <div className="flex items-start gap-2">
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
        <Sparkles className="size-4 text-primary" aria-hidden="true" />
      </div>
      <div className="max-w-[85%] space-y-2 wrap-break-word rounded-2xl rounded-bl-sm border bg-card px-3.5 py-2.5">
        {contentNodes}
        {showThinking ? <ThinkingIndicator /> : null}
        {isStreaming && hasText && !showThinking ? (
          <span
            aria-hidden="true"
            className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-foreground/70 align-middle"
          />
        ) : null}
      </div>
    </div>
  )
}

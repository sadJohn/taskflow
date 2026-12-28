import { Link } from '@tanstack/react-router'
import { Bot, Sparkles } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSession } from '@/features/auth/auth-hooks'
import { ApiError } from '@/lib/api-error'
import { toastError } from '@/lib/utils'
import { useSupportChat } from '../ai-chat'
import { ChatPanel } from './chat-panel'

const EXAMPLE_KEYS = [
  'support.examples.whatCanDo',
  'support.examples.howToCreateProject',
  'support.examples.howToAssignTask',
  'support.examples.loginMethods',
] as const

export function SupportChat(): ReactNode {
  const { t } = useTranslation()
  const session = useSession()
  const [draft, setDraft] = useState('')
  const lastSentRef = useRef('')
  const [errorText, setErrorText] = useState<string | null>(null)

  const handleChatError = (error: unknown) => {
    toastError(error)
    setErrorText(error instanceof ApiError ? error.message : t('support.error'))
    // 请求失败时把已发送的草稿恢复到输入区，避免用户输入丢失
    setDraft((current) => (current === '' ? lastSentRef.current : current))
  }

  const { messages, status, sendMessage, stop } = useSupportChat({ onError: handleChatError })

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

  const isGenerating = status === 'submitted' || status === 'streaming'

  const emptyContent = (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
        <Bot className="size-6 text-primary" aria-hidden="true" />
      </div>
      <p className="text-base font-medium">{t('support.welcome')}</p>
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

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      <div className="flex h-[calc(100dvh-9.5rem)] min-h-140 flex-col overflow-hidden rounded-xl border bg-background">
        <div className="flex shrink-0 items-center gap-3 border-b px-4 py-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold">{t('support.title')}</h1>
            <p className="text-sm text-muted-foreground">{t('support.description')}</p>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <ChatPanel
            messages={messages}
            isGenerating={isGenerating}
            showToolParts={false}
            emptyContent={emptyContent}
            errorText={errorText}
            draft={draft}
            onDraftChange={setDraft}
            onSend={handleSend}
            onStop={stop}
            placeholder={t('support.input.placeholder')}
            hint={t('support.input.hint')}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
        <span>{t('support.footer')}</span>
        {session.data ? (
          <Link to="/ai" className="underline underline-offset-4 hover:text-foreground">
            {t('support.goToAssistant')}
          </Link>
        ) : null}
      </div>
    </div>
  )
}

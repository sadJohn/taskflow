import { Send, Square } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { shouldSubmitOnKeyDown } from '../ai-chat'

interface ChatInputProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  isGenerating: boolean
  disabled?: boolean
  placeholder: string
  hint: string
}

// 约 5 行输入高度上限，超出后内部滚动
const MAX_TEXTAREA_HEIGHT_PX = 128

export function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  isGenerating,
  disabled = false,
  placeholder,
  hint,
}: ChatInputProps): ReactNode {
  const { t } = useTranslation()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    if (!value) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`
  }, [value])

  const canSend = value.trim().length > 0 && !disabled && !isGenerating

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!shouldSubmitOnKeyDown(event.nativeEvent)) return
    event.preventDefault()
    if (canSend) onSend()
  }

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <Textarea
          ref={textareaRef}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder={placeholder}
          className="max-h-32 min-h-10 flex-1 resize-none overflow-y-auto py-2"
        />
        {isGenerating ? (
          <Button size="icon" aria-label={t('ai.input.stop')} onClick={onStop} className="shrink-0">
            <Square className="size-4" />
          </Button>
        ) : (
          <Button
            size="icon"
            aria-label={t('ai.input.send')}
            disabled={!canSend}
            onClick={onSend}
            className="shrink-0"
          >
            <Send className="size-4" />
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

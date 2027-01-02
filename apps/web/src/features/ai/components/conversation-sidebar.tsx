import type { AiConversationDto } from '@repo/shared'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { useLanguage } from '@/hooks/use-language'
import { cn, toastError, toastSuccess } from '@/lib/utils'
import { formatConversationTime } from '../ai-chat'
import { useDeleteConversation } from '../ai-hooks'

interface ConversationSidebarProps {
  items: AiConversationDto[]
  activeId: string | null
  isPending: boolean
  isError: boolean
  errorMessage: string
  onRetry: () => void
  onSelect: (id: string) => void
  onNew: () => void
  onDeleted: () => void
}

export function ConversationSidebar({
  items,
  activeId,
  isPending,
  isError,
  errorMessage,
  onRetry,
  onSelect,
  onNew,
  onDeleted,
}: ConversationSidebarProps): ReactNode {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const deleteMutation = useDeleteConversation()
  const [deleteTarget, setDeleteTarget] = useState<AiConversationDto | null>(null)

  const sortedItems = [...items].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  )

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    const deletingId = deleteTarget.id
    deleteMutation.mutate(deletingId, {
      onSuccess: () => {
        toastSuccess('ai.deleteSuccess')
        setDeleteTarget(null)
        // onDeleted 无 id 参数，由侧栏判断删除的是当前会话时才通知页面回到新对话态
        if (deletingId === activeId) onDeleted()
      },
      onError: (error) => {
        toastError(error)
        setDeleteTarget(null)
      },
    })
  }

  return (
    <aside className="hidden w-60 shrink-0 flex-col border-r md:flex">
      <div className="shrink-0 p-3">
        <Button className="w-full" onClick={onNew}>
          <Plus className="size-4" />
          {t('ai.newConversation')}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {isPending ? (
          <DelayedSkeleton pending={isPending} className="space-y-2">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </DelayedSkeleton>
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 px-2 py-6 text-center">
            <p className="text-xs text-muted-foreground">{errorMessage}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              {t('common.retry')}
            </Button>
          </div>
        ) : sortedItems.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-muted-foreground">
            {t('ai.emptyConversations')}
          </p>
        ) : (
          <ul className="space-y-1">
            {sortedItems.map((conversation) => {
              const isActive = conversation.id === activeId
              return (
                <li key={conversation.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => onSelect(conversation.id)}
                    className={cn(
                      'flex w-full flex-col items-start gap-0.5 rounded-md px-2.5 py-2 pr-9 text-left transition-colors hover:bg-muted/70',
                      isActive && 'bg-muted',
                    )}
                  >
                    <span className="w-full truncate text-sm font-medium">
                      {conversation.title}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatConversationTime(conversation.updatedAt, undefined, language)}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('ai.deleteTitle')}
                    onClick={(event) => {
                      event.stopPropagation()
                      setDeleteTarget(conversation)
                    }}
                    className={cn(
                      'absolute top-1/2 right-1.5 -translate-y-1/2 rounded-sm p-1 text-muted-foreground opacity-0 transition-[opacity,color,transform] duration-200 ease-out hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 motion-safe:hover:scale-110 motion-safe:active:scale-[0.95]',
                      isActive && 'opacity-100',
                    )}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null)
        }}
        title={t('ai.deleteTitle')}
        description={t('ai.deleteDescription')}
        confirmLabel={t('ai.deleteConfirm')}
        confirmVariant="destructive"
        onConfirm={handleConfirmDelete}
        isPending={deleteMutation.isPending}
      />
    </aside>
  )
}

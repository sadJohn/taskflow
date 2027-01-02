import type { AiDocumentStatus, AiKnowledgeDocumentDto } from '@repo/shared'
import { AlertCircle, CheckCircle2, Clock, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { Fragment, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Pagination } from '@/components/pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { useLanguage } from '@/hooks/use-language'
import { ApiError } from '@/lib/api-error'
import { cn, toastError, toastSuccess } from '@/lib/utils'
import { formatConversationTime } from '../ai-chat'
import {
  KNOWLEDGE_LIST_PAGE_SIZE,
  useDeleteKnowledgeDocument,
  useKnowledgeDocuments,
  useReindexKnowledgeDocument,
} from '../ai-hooks'
import { formatFileSize } from '../knowledge-file'

interface KnowledgeDocumentListProps {
  page: number
  onPageChange: (page: number) => void
}

const STATUS_STYLES: Record<AiDocumentStatus, string> = {
  pending: 'border-transparent bg-muted text-muted-foreground',
  processing: 'border-transparent bg-blue-500/10 text-blue-600 dark:text-blue-400',
  ready: 'border-transparent bg-green-500/10 text-green-600 dark:text-green-400',
  failed: 'border-transparent bg-destructive/10 text-destructive',
}

function KnowledgeStatusBadge({ status }: { status: AiDocumentStatus }): ReactNode {
  const { t } = useTranslation()

  const icon =
    status === 'processing' ? (
      <Loader2 className="size-3 animate-spin" />
    ) : status === 'ready' ? (
      <CheckCircle2 className="size-3" />
    ) : status === 'failed' ? (
      <AlertCircle className="size-3" />
    ) : (
      <Clock className="size-3" />
    )

  return (
    <Badge
      className={cn('inline-flex items-center gap-1 whitespace-nowrap', STATUS_STYLES[status])}
    >
      {icon}
      {t(`admin.knowledge.status.${status}`)}
    </Badge>
  )
}

export function KnowledgeDocumentList({
  page,
  onPageChange,
}: KnowledgeDocumentListProps): ReactNode {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { data, isPending, isError, error, refetch } = useKnowledgeDocuments(page)
  const reindexMutation = useReindexKnowledgeDocument()
  const deleteMutation = useDeleteKnowledgeDocument()
  const [deleteTarget, setDeleteTarget] = useState<AiKnowledgeDocumentDto | null>(null)

  const items = data?.items ?? []

  const failureText = (document: AiKnowledgeDocumentDto) =>
    t('admin.knowledge.list.failureReason', {
      reason: document.errorMessage ?? t('admin.knowledge.status.failed'),
    })

  const handleReindex = (id: string) => {
    reindexMutation.mutate(id, {
      onSuccess: () => toastSuccess('admin.knowledge.reindex.success'),
      onError: (mutationError) => toastError(mutationError),
    })
  }

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    deleteMutation.mutate(deleteTarget.id, {
      onSuccess: () => {
        toastSuccess('admin.knowledge.delete.success')
        setDeleteTarget(null)
        if (items.length === 1 && page > 1) {
          onPageChange(page - 1)
        }
      },
      onError: (mutationError) => {
        toastError(mutationError)
        setDeleteTarget(null)
      },
    })
  }

  const renderActions = (document: AiKnowledgeDocumentDto) => {
    const isReindexDisabled = document.status === 'pending' || document.status === 'processing'
    const reindexLabel =
      document.status === 'failed'
        ? t('admin.knowledge.actions.retry')
        : t('admin.knowledge.actions.reindex')

    return (
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="sm"
          className={cn('gap-1 text-muted-foreground', isReindexDisabled && 'opacity-50')}
          disabled={isReindexDisabled}
          onClick={() => handleReindex(document.id)}
        >
          <RefreshCw className="size-3.5" />
          {reindexLabel}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('admin.knowledge.actions.delete')}
          title={t('admin.knowledge.actions.delete')}
          className="size-8 text-muted-foreground hover:text-destructive"
          onClick={() => setDeleteTarget(document)}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t('admin.knowledge.list.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {isPending ? (
            <DelayedSkeleton pending={isPending} className="space-y-2">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </DelayedSkeleton>
          ) : isError ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-sm font-medium">{t('admin.knowledge.list.loadError')}</p>
              <p className="text-xs text-muted-foreground">
                {error instanceof ApiError ? error.message : null}
              </p>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                {t('common.retry')}
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('admin.knowledge.list.empty')}
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-220 table-fixed text-sm">
                  <thead>
                    <tr className="h-10 border-b text-left text-xs text-muted-foreground">
                      <th className="px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.title')}
                      </th>
                      <th className="w-36 px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.fileName')}
                      </th>
                      <th className="w-20 px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.size')}
                      </th>
                      <th className="w-16 px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.chunks')}
                      </th>
                      <th className="w-28 px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.status')}
                      </th>
                      <th className="w-32 px-4 py-0 font-medium">
                        {t('admin.knowledge.list.columns.updatedAt')}
                      </th>
                      <th className="w-40 px-4 py-0 text-right font-medium">
                        {t('admin.knowledge.list.columns.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((document) => (
                      <Fragment key={document.id}>
                        <tr className="h-14 border-b last:border-b-0">
                          <td className="h-14 px-4 py-0 align-middle">
                            <p className="truncate font-medium" title={document.title}>
                              {document.title}
                            </p>
                          </td>
                          <td className="h-14 px-4 py-0 align-middle text-muted-foreground">
                            <p className="truncate" title={document.fileName}>
                              {document.fileName}
                            </p>
                          </td>
                          <td className="h-14 px-4 py-0 align-middle text-muted-foreground">
                            <p className="truncate">{formatFileSize(document.sizeBytes)}</p>
                          </td>
                          <td className="h-14 px-4 py-0 align-middle text-muted-foreground">
                            <p className="truncate">{document.chunkCount}</p>
                          </td>
                          <td className="h-14 px-4 py-0 align-middle">
                            <KnowledgeStatusBadge status={document.status} />
                          </td>
                          <td className="h-14 px-4 py-0 align-middle text-muted-foreground">
                            <p className="truncate">
                              {formatConversationTime(document.updatedAt, undefined, language)}
                            </p>
                          </td>
                          <td className="h-14 px-4 py-0 align-middle">{renderActions(document)}</td>
                        </tr>
                        {document.status === 'failed' ? (
                          <tr className="h-8 border-b last:border-b-0">
                            <td colSpan={7} className="h-8 px-4 py-0 align-middle">
                              <p
                                className="truncate text-xs text-destructive"
                                title={failureText(document)}
                              >
                                {failureText(document)}
                              </p>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 md:hidden">
                {items.map((document) => (
                  <Card key={document.id} className="space-y-2 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium" title={document.title}>
                          {document.title}
                        </p>
                        <p
                          className="truncate text-xs text-muted-foreground"
                          title={document.fileName}
                        >
                          {document.fileName}
                        </p>
                      </div>
                      <KnowledgeStatusBadge status={document.status} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="whitespace-nowrap">
                        {t('admin.knowledge.list.columns.size')}:{' '}
                        {formatFileSize(document.sizeBytes)}
                      </span>
                      <span className="whitespace-nowrap">
                        {t('admin.knowledge.list.columns.chunks')}: {document.chunkCount}
                      </span>
                      <span className="whitespace-nowrap">
                        {formatConversationTime(document.updatedAt, undefined, language)}
                      </span>
                    </div>
                    {document.status === 'failed' ? (
                      <p
                        className="truncate text-xs text-destructive"
                        title={failureText(document)}
                      >
                        {failureText(document)}
                      </p>
                    ) : null}
                    {renderActions(document)}
                  </Card>
                ))}
              </div>
              <Pagination
                page={data?.page ?? page}
                pageSize={KNOWLEDGE_LIST_PAGE_SIZE}
                total={data?.total ?? 0}
                onPageChange={onPageChange}
              />
            </>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMutation.isPending) setDeleteTarget(null)
        }}
        title={t('admin.knowledge.delete.title')}
        description={t('admin.knowledge.delete.description')}
        confirmLabel={t('admin.knowledge.delete.confirm')}
        confirmVariant="destructive"
        onConfirm={handleConfirmDelete}
        isPending={deleteMutation.isPending}
      />
    </>
  )
}

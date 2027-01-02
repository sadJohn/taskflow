import {
  TASK_ATTACHMENT_MAX_COUNT,
  TASK_ATTACHMENT_MAX_TOTAL_BYTES,
  type TaskAttachmentDto,
} from '@repo/shared'
import { Download, FileText, Loader2, Paperclip, Trash2 } from 'lucide-react'
import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api-error'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  formatAttachmentSize,
  TASK_ATTACHMENT_ACCEPT,
  validateTaskAttachmentFile,
} from '../task-attachment'
import { getTaskAttachmentDownloadUrl } from '../task-attachment-api'
import {
  useDeleteTaskAttachment,
  useTaskAttachments,
  useUploadTaskAttachment,
} from '../task-attachment-hooks'

// 通过隐藏链接触发下载：响应带 Content-Disposition: attachment，浏览器不会跳转，
// 也不能用 window.open，否则新标签页会短暂打开再关闭导致页面闪烁且可能被拦截
function triggerBrowserDownload(url: string): void {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = ''
  anchor.rel = 'noopener noreferrer'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

export function TaskAttachmentsSection({ taskId }: { taskId: string }): ReactNode {
  const { t } = useTranslation()
  const listQuery = useTaskAttachments(taskId)
  const uploadMutation = useUploadTaskAttachment(taskId)
  const deleteMutation = useDeleteTaskAttachment(taskId)
  const [isUploading, setIsUploading] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TaskAttachmentDto | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const attachments = listQuery.data ?? []
  const limitReached = attachments.length >= TASK_ATTACHMENT_MAX_COUNT

  const handleSelectedFiles = async (files: File[]): Promise<void> => {
    if (files.length === 0) return
    const baseCount = attachments.length
    const baseBytes = attachments.reduce((sum, item) => sum + item.sizeBytes, 0)
    let uploadedCount = 0
    let uploadedBytes = 0
    setIsUploading(true)
    try {
      for (const file of files) {
        const validationError = validateTaskAttachmentFile(file)
        if (validationError) {
          toastError(validationError)
          continue
        }
        if (baseCount + uploadedCount >= TASK_ATTACHMENT_MAX_COUNT) {
          toastError('tasks.attachments.limitReached')
          break
        }
        if (baseBytes + uploadedBytes + file.size > TASK_ATTACHMENT_MAX_TOTAL_BYTES) {
          toastError('tasks.attachments.totalTooLarge')
          break
        }
        try {
          await uploadMutation.mutateAsync(file)
          uploadedCount += 1
          uploadedBytes += file.size
        } catch (error) {
          toastError(error)
        }
      }
    } finally {
      if (mountedRef.current) {
        setIsUploading(false)
      }
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? [])
    // 清空以便再次选择同一文件也能触发 change
    event.target.value = ''
    void handleSelectedFiles(files)
  }

  const handleDownload = async (attachmentId: string): Promise<void> => {
    try {
      const { url } = await getTaskAttachmentDownloadUrl(taskId, attachmentId)
      triggerBrowserDownload(url)
    } catch (error) {
      toastError(
        error instanceof ApiError && error.messageKey ? error : 'tasks.attachments.downloadFailed',
      )
    }
  }

  const handleDelete = async (attachmentId: string): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(attachmentId)
      setDeleteTarget(null)
      toastSuccess('tasks.attachments.deleteSuccess')
    } catch (error) {
      toastError(
        error instanceof ApiError && error.messageKey ? error : 'tasks.attachments.deleteFailed',
      )
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">{t('tasks.attachments.title')}</CardTitle>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {attachments.length}/{TASK_ATTACHMENT_MAX_COUNT}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={isUploading || limitReached}
                title={limitReached ? t('tasks.attachments.limitReached') : undefined}
                onClick={() => fileInputRef.current?.click()}
              >
                {isUploading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Paperclip className="size-4" />
                )}
                {isUploading ? t('tasks.attachments.uploading') : t('tasks.attachments.upload')}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={TASK_ATTACHMENT_ACCEPT}
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {listQuery.isPending ? (
            <DelayedSkeleton pending={listQuery.isPending} className="space-y-2">
              {[0, 1].map((index) => (
                <Skeleton key={index} className="h-12 w-full" />
              ))}
            </DelayedSkeleton>
          ) : listQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm text-destructive" role="alert">
                  {t('tasks.attachments.loadError')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {listQuery.error instanceof ApiError
                    ? listQuery.error.message
                    : t('common.internal_error')}
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  void listQuery.refetch()
                }}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('tasks.attachments.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {attachments.map((item: TaskAttachmentDto) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="text-sm wrap-break-word">{item.originalName}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatAttachmentSize(item.sizeBytes)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void handleDownload(item.id)
                      }}
                    >
                      <Download className="size-4" />
                      {t('tasks.attachments.download')}
                    </Button>
                    {item.canDelete ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setDeleteTarget(item)
                        }}
                      >
                        <Trash2 className="size-4" />
                        {t('tasks.attachments.delete')}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t('tasks.attachments.deleteTitle')}
        description={t('tasks.attachments.deleteDescription', {
          name: deleteTarget?.originalName ?? '',
        })}
        confirmLabel={t('tasks.attachments.deleteConfirm')}
        confirmVariant="destructive"
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) {
            void handleDelete(deleteTarget.id)
          }
        }}
      />
    </>
  )
}

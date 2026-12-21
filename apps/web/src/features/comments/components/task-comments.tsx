import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Pagination } from '@/components/pagination'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { UserAvatar } from '@/components/user-avatar'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import type { TranslationKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { listItemVariants } from '@/lib/motion'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  type CommentFormValues,
  commentFormSchema,
  emptyCommentFormValues,
  toCreateCommentInput,
} from '../comment-form'
import { useCreateComment, useTaskComments } from '../comment-hooks'

const COMMENTS_PAGE_SIZE = 10

export function TaskComments({ taskId }: { taskId: string }) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const [page, setPage] = useState(1)
  const query = { page, pageSize: COMMENTS_PAGE_SIZE }
  const commentsQuery = useTaskComments(taskId, query)
  const createMutation = useCreateComment(taskId)

  const form = useForm<CommentFormValues>({
    resolver: zodResolver(commentFormSchema),
    defaultValues: emptyCommentFormValues,
  })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = form

  const onSubmit = handleSubmit(async (values) => {
    try {
      await createMutation.mutateAsync(toCreateCommentInput(values))
      toastSuccess('comments.toast.created')
      reset()
      setPage(1)
    } catch (error) {
      // 失败时保留输入内容以便重试
      toastError(error)
    }
  })

  const isPosting = isSubmitting || createMutation.isPending
  const comments = commentsQuery.data?.items ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('comments.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="space-y-2" onSubmit={onSubmit} noValidate>
          <Textarea placeholder={t('comments.placeholder')} {...register('content')} />
          {errors.content?.message ? (
            <p className="text-xs text-destructive" role="alert">
              {t(errors.content.message as TranslationKey)}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={isPosting}>
              {isPosting ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('comments.submit')}
            </Button>
          </div>
        </form>

        {commentsQuery.isPending ? (
          <div className="space-y-2">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-16 w-full" />
            ))}
          </div>
        ) : commentsQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm text-destructive" role="alert">
                {t('comments.loadError')}
              </p>
              <p className="text-xs text-muted-foreground">
                {commentsQuery.error instanceof ApiError
                  ? commentsQuery.error.message
                  : t('common.internal_error')}
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => {
                void commentsQuery.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : comments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('comments.empty')}</p>
        ) : (
          <>
            <ul className="space-y-3">
              <AnimatePresence mode="popLayout">
                {comments.map((comment) => (
                  <motion.li
                    key={comment.id}
                    layout="position"
                    variants={listItemVariants}
                    initial="hidden"
                    animate="visible"
                    exit="exit"
                    className="rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <UserAvatar
                          name={comment.authorName}
                          imageUrl={comment.authorImageUrl}
                          size="sm"
                        />
                        <span className="text-sm font-medium">{comment.authorName}</span>
                      </span>
                      <time className="text-xs text-muted-foreground">
                        {formatDateTime(comment.createdAt, language)}
                      </time>
                    </div>
                    <p className="mt-1.5 text-sm whitespace-pre-wrap wrap-break-word">
                      {comment.content}
                    </p>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            <Pagination
              page={commentsQuery.data?.page ?? page}
              pageSize={commentsQuery.data?.pageSize ?? COMMENTS_PAGE_SIZE}
              total={commentsQuery.data?.total ?? 0}
              onPageChange={setPage}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}

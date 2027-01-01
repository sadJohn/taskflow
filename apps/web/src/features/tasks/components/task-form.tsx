import { zodResolver } from '@hookform/resolvers/zod'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskDto,
  type TaskPriority,
  type TaskStatus,
} from '@repo/shared'
import { Loader2 } from 'lucide-react'
import { useCallback, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  SELECT_EMPTY_VALUE,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { UserSelect } from '@/components/user-select'
import { useProjectList, useProjectMembers } from '@/features/projects/project-hooks'
import { PROJECT_OPTIONS_QUERY } from '@/features/projects/project-query'
import { type TranslationKey, translateKey } from '@/i18n'
import { type PendingSubmission, resolveIdempotencyKey } from '@/lib/idempotency'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  emptyTaskFormValues,
  getAllowedStatusOptions,
  type TaskFormValues,
  taskFormSchema,
  taskToFormValues,
  toCreateTaskInput,
  toUpdateTaskInput,
} from '../task-form'
import { useCreateTask, useUpdateTask } from '../task-hooks'
import { TaskDescriptionField } from './task-description-field'

const STATUS_LABEL_KEYS: Record<TaskStatus, TranslationKey> = {
  todo: 'tasks.status.todo',
  in_progress: 'tasks.status.in_progress',
  completed: 'tasks.status.completed',
}

const PRIORITY_LABEL_KEYS: Record<TaskPriority, TranslationKey> = {
  low: 'tasks.priority.low',
  medium: 'tasks.priority.medium',
  high: 'tasks.priority.high',
  urgent: 'tasks.priority.urgent',
}

export interface TaskFormProps {
  task?: TaskDto
  defaultProjectId?: string
  layout?: 'dialog' | 'page'
  onCancel: () => void
  onSubmitted: () => void
  onUploadingChange?: (uploading: boolean) => void
}

export function TaskForm({
  task,
  defaultProjectId,
  layout = 'dialog',
  onCancel,
  onSubmitted,
  onUploadingChange,
}: TaskFormProps) {
  const { t } = useTranslation()
  const createMutation = useCreateTask()
  const updateMutation = useUpdateTask()
  const isEdit = task !== undefined
  const projectsQuery = useProjectList(PROJECT_OPTIONS_QUERY)
  const pendingKeyRef = useRef<PendingSubmission | null>(null)
  const [isImageUploading, setIsImageUploading] = useState(false)

  const form = useForm<TaskFormValues>({
    resolver: zodResolver(taskFormSchema),
    defaultValues: task
      ? taskToFormValues(task)
      : { ...emptyTaskFormValues, projectId: defaultProjectId ?? '' },
  })
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    control,
    formState: { errors, isSubmitting },
  } = form
  const selectedProjectId = watch('projectId')
  const membersQuery = useProjectMembers(selectedProjectId || null)

  const handleUploadingChange = useCallback(
    (uploading: boolean) => {
      setIsImageUploading(uploading)
      onUploadingChange?.(uploading)
    },
    [onUploadingChange],
  )

  const statusOptions: readonly TaskStatus[] = task
    ? getAllowedStatusOptions(task.status)
    : TASK_STATUSES

  const onSubmit = handleSubmit(async (values) => {
    if (isImageUploading) return
    try {
      if (task) {
        await updateMutation.mutateAsync({ id: task.id, input: toUpdateTaskInput(values) })
        toastSuccess('tasks.toast.updated')
      } else {
        const input = toCreateTaskInput(values)
        const submission = resolveIdempotencyKey(pendingKeyRef.current, JSON.stringify(input))
        pendingKeyRef.current = submission
        await createMutation.mutateAsync({ input, idempotencyKey: submission.key })
        pendingKeyRef.current = null
        toastSuccess('tasks.toast.created')
      }
      onSubmitted()
    } catch (error) {
      // 失败时保留表单以便重试，409 等业务错误按后端 messageKey 本地化展示
      toastError(error)
    }
  })

  const isPending = isSubmitting || createMutation.isPending || updateMutation.isPending

  const handleCancel = (): void => {
    // 图片上传中不允许离开，避免上传结果写回已卸载的表单
    if (isImageUploading) return
    onCancel()
  }

  const titleField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-title">{t('tasks.form.title')}</Label>
      <Input
        id="task-form-title"
        placeholder={t('tasks.form.titlePlaceholder')}
        {...register('title')}
      />
      {errors.title?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.title.message)}
        </p>
      ) : null}
    </div>
  )

  const descriptionField = (
    <div className="grid gap-2">
      <Controller
        control={control}
        name="description"
        render={({ field }) => (
          <TaskDescriptionField
            id="task-form-description"
            name={field.name}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            onUploadingChange={handleUploadingChange}
            unlimitedHeight={layout === 'page'}
            ref={field.ref}
          />
        )}
      />
      {errors.description?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.description.message)}
        </p>
      ) : null}
    </div>
  )

  const statusField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-status">{t('tasks.form.status')}</Label>
      <Controller
        control={control}
        name="status"
        render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id="task-form-status" onBlur={field.onBlur}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusOptions.map((status) => (
                <SelectItem key={status} value={status}>
                  {t(STATUS_LABEL_KEYS[status])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      {errors.status?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.status.message)}
        </p>
      ) : null}
    </div>
  )

  const priorityField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-priority">{t('tasks.form.priority')}</Label>
      <Controller
        control={control}
        name="priority"
        render={({ field }) => (
          <Select value={field.value} onValueChange={field.onChange}>
            <SelectTrigger id="task-form-priority" onBlur={field.onBlur}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TASK_PRIORITIES.map((priority) => (
                <SelectItem key={priority} value={priority}>
                  {t(PRIORITY_LABEL_KEYS[priority])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      {errors.priority?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.priority.message)}
        </p>
      ) : null}
    </div>
  )

  const projectField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-project">{t('tasks.form.project')}</Label>
      <Controller
        control={control}
        name="projectId"
        render={({ field }) => (
          <Select
            value={field.value || SELECT_EMPTY_VALUE}
            onValueChange={(value) => {
              field.onChange(value === SELECT_EMPTY_VALUE ? '' : value)
              setValue('assigneeId', '')
            }}
          >
            <SelectTrigger id="task-form-project" onBlur={field.onBlur}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SELECT_EMPTY_VALUE}>{t('tasks.form.noProject')}</SelectItem>
              {(projectsQuery.data?.items ?? []).map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      {errors.projectId?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.projectId.message)}
        </p>
      ) : null}
    </div>
  )

  const assigneeField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-assignee">{t('tasks.form.assignee')}</Label>
      <Controller
        control={control}
        name="assigneeId"
        render={({ field }) => (
          <UserSelect
            id="task-form-assignee"
            value={field.value ?? ''}
            onChange={field.onChange}
            users={(membersQuery.data ?? []).map((member) => ({
              id: member.userId,
              name: member.name,
              imageUrl: member.imageUrl,
            }))}
            unassignedLabel={t('tasks.form.unassigned')}
            disabled={!selectedProjectId}
            ariaLabel={t('tasks.form.assignee')}
          />
        )}
      />
      {errors.assigneeId?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.assigneeId.message)}
        </p>
      ) : null}
    </div>
  )

  const dueAtField = (
    <div className="grid gap-2">
      <Label htmlFor="task-form-due-at">{t('tasks.form.dueAt')}</Label>
      <Input id="task-form-due-at" type="datetime-local" {...register('dueAt')} />
      {errors.dueAt?.message ? (
        <p className="text-xs text-destructive" role="alert">
          {translateKey(errors.dueAt.message)}
        </p>
      ) : null}
    </div>
  )

  const submitButton = (
    <Button type="submit" disabled={isPending || isImageUploading}>
      {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
      {t(isEdit ? 'tasks.form.submitEdit' : 'tasks.form.submitCreate')}
    </Button>
  )

  if (layout === 'page') {
    return (
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div className="min-w-0 space-y-3">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('tasks.form.content')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {titleField}
                {descriptionField}
              </CardContent>
            </Card>
          </div>

          <div className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:self-start lg:overflow-y-auto">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('tasks.detail.properties')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {statusField}
                {priorityField}
                {projectField}
                {assigneeField}
                {dueAtField}
              </CardContent>
            </Card>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCancel}
                disabled={isPending || isImageUploading}
              >
                {t('common.cancel')}
              </Button>
              {submitButton}
            </div>
          </div>
        </div>
      </form>
    )
  }

  return (
    <form className="mt-4 grid gap-4" onSubmit={onSubmit} noValidate>
      {titleField}
      {descriptionField}

      <div className="grid gap-4 sm:grid-cols-2">
        {statusField}
        {priorityField}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {projectField}
        {assigneeField}
      </div>

      {dueAtField}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={handleCancel} disabled={isImageUploading}>
          {t('common.cancel')}
        </Button>
        {submitButton}
      </DialogFooter>
    </form>
  )
}

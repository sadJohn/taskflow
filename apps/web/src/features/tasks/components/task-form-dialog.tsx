import { zodResolver } from '@hookform/resolvers/zod'
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskDto,
  type TaskPriority,
  type TaskStatus,
} from '@repo/shared'
import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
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

interface TaskFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  task?: TaskDto
  defaultProjectId?: string
}

export function TaskFormDialog({
  open,
  onOpenChange,
  task,
  defaultProjectId,
}: TaskFormDialogProps) {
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
    reset,
    setValue,
    watch,
    control,
    formState: { errors, isSubmitting },
  } = form
  const selectedProjectId = watch('projectId')
  const membersQuery = useProjectMembers(selectedProjectId || null)

  useEffect(() => {
    if (open) {
      setIsImageUploading(false)
      reset(
        task
          ? taskToFormValues(task)
          : { ...emptyTaskFormValues, projectId: defaultProjectId ?? '' },
      )
    }
  }, [open, task, defaultProjectId, reset])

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
      onOpenChange(false)
    } catch (error) {
      // 失败时保留弹窗以便重试，409 等业务错误按后端 messageKey 本地化展示
      toastError(error)
    }
  })

  const isPending = isSubmitting || createMutation.isPending || updateMutation.isPending

  const handleOpenChange = (next: boolean): void => {
    // 图片上传中不允许关闭弹窗，避免上传结果写回已重置的表单
    if (!next && isImageUploading) return
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader className="gap-2">
          <DialogTitle>{t(isEdit ? 'tasks.form.editTitle' : 'tasks.form.createTitle')}</DialogTitle>
          <DialogDescription>{t('tasks.form.dialogHint')}</DialogDescription>
        </DialogHeader>

        <form className="mt-4 grid gap-4" onSubmit={onSubmit} noValidate>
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
                  onUploadingChange={setIsImageUploading}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="task-form-status">{t('tasks.form.status')}</Label>
              <Select id="task-form-status" {...register('status')}>
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {t(STATUS_LABEL_KEYS[status])}
                  </option>
                ))}
              </Select>
              {errors.status?.message ? (
                <p className="text-xs text-destructive" role="alert">
                  {translateKey(errors.status.message)}
                </p>
              ) : null}
            </div>

            <div className="grid gap-2">
              <Label htmlFor="task-form-priority">{t('tasks.form.priority')}</Label>
              <Select id="task-form-priority" {...register('priority')}>
                {TASK_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {t(PRIORITY_LABEL_KEYS[priority])}
                  </option>
                ))}
              </Select>
              {errors.priority?.message ? (
                <p className="text-xs text-destructive" role="alert">
                  {translateKey(errors.priority.message)}
                </p>
              ) : null}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="task-form-project">{t('tasks.form.project')}</Label>
              <Select
                id="task-form-project"
                value={selectedProjectId}
                {...register('projectId', { onChange: () => setValue('assigneeId', '') })}
              >
                <option value="">{t('tasks.form.noProject')}</option>
                {(projectsQuery.data?.items ?? []).map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </Select>
              {errors.projectId?.message ? (
                <p className="text-xs text-destructive" role="alert">
                  {translateKey(errors.projectId.message)}
                </p>
              ) : null}
            </div>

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
          </div>

          <div className="grid gap-2">
            <Label htmlFor="task-form-due-at">{t('tasks.form.dueAt')}</Label>
            <Input id="task-form-due-at" type="datetime-local" {...register('dueAt')} />
            {errors.dueAt?.message ? (
              <p className="text-xs text-destructive" role="alert">
                {translateKey(errors.dueAt.message)}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('common.cancel')}</Button>
            </DialogClose>
            <Button type="submit" disabled={isPending || isImageUploading}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t(isEdit ? 'tasks.form.submitEdit' : 'tasks.form.submitCreate')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

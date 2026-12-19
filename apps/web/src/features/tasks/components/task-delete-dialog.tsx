import type { TaskDto } from '@repo/shared'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { toastError, toastSuccess } from '@/lib/utils'
import { useDeleteTask } from '../task-hooks'

interface TaskDeleteDialogProps {
  task: TaskDto
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function TaskDeleteDialog({ task, open, onOpenChange }: TaskDeleteDialogProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const deleteMutation = useDeleteTask()

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(task.id)
      toastSuccess('tasks.toast.deleted')
      onOpenChange(false)
      void navigate({ to: '/tasks' })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('tasks.delete.title')}
      description={t('tasks.delete.description', { title: task.title })}
      confirmLabel={t('tasks.delete.confirm')}
      confirmVariant="destructive"
      isPending={deleteMutation.isPending}
      onConfirm={() => {
        void handleDelete()
      }}
    />
  )
}

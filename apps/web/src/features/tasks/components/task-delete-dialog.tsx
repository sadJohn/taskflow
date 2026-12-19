import type { TaskDto } from '@repo/shared'
import { useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="gap-2">
          <DialogTitle>{t('tasks.delete.title')}</DialogTitle>
          <DialogDescription>
            {t('tasks.delete.description', { title: task.title })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="mt-6">
          <DialogClose asChild>
            <Button variant="outline">{t('common.cancel')}</Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={deleteMutation.isPending}
            onClick={() => {
              void handleDelete()
            }}
          >
            {deleteMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('tasks.delete.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

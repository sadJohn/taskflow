import type { TaskDto } from '@repo/shared'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { TaskForm } from './task-form'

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
  const [isImageUploading, setIsImageUploading] = useState(false)
  const isEdit = task !== undefined

  const handleOpenChange = (next: boolean): void => {
    // 图片上传中不允许关闭弹窗，避免上传结果写回已重置的表单
    if (!next && isImageUploading) return
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader className="gap-2">
          <DialogTitle>{t(isEdit ? 'tasks.form.editTitle' : 'tasks.form.createTitle')}</DialogTitle>
          <DialogDescription>{t('tasks.form.dialogHint')}</DialogDescription>
        </DialogHeader>

        <TaskForm
          task={task}
          defaultProjectId={defaultProjectId}
          onCancel={() => handleOpenChange(false)}
          onSubmitted={() => handleOpenChange(false)}
          onUploadingChange={setIsImageUploading}
        />
      </DialogContent>
    </Dialog>
  )
}

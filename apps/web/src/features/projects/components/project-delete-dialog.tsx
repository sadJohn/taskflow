import type { ProjectDto } from '@repo/shared'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { toastError, toastSuccess } from '@/lib/utils'
import { useDeleteProject } from '../project-hooks'

interface ProjectDeleteDialogProps {
  project: ProjectDto
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ProjectDeleteDialog({ project, open, onOpenChange }: ProjectDeleteDialogProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const deleteMutation = useDeleteProject()

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(project.id)
      toastSuccess('projects.toast.deleted')
      onOpenChange(false)
      void navigate({ to: '/projects' })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.delete.title')}
      description={t('projects.delete.description', { name: project.name })}
      confirmLabel={t('projects.delete.confirm')}
      confirmVariant="destructive"
      isPending={deleteMutation.isPending}
      onConfirm={() => {
        void handleDelete()
      }}
    />
  )
}

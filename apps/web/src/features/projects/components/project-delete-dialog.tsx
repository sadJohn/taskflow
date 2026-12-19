import type { ProjectDto } from '@repo/shared'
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader className="gap-2">
          <DialogTitle>{t('projects.delete.title')}</DialogTitle>
          <DialogDescription>
            {t('projects.delete.description', { name: project.name })}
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
            {t('projects.delete.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

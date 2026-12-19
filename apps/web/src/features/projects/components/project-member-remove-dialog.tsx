import type { ProjectDto, ProjectMemberDto } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { toastError, toastSuccess } from '@/lib/utils'
import { useRemoveProjectMember } from '../project-hooks'

interface ProjectMemberRemoveDialogProps {
  project: ProjectDto
  member: ProjectMemberDto
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ProjectMemberRemoveDialog({
  project,
  member,
  open,
  onOpenChange,
}: ProjectMemberRemoveDialogProps) {
  const { t } = useTranslation()
  const removeMutation = useRemoveProjectMember(project.id)

  const handleRemove = async () => {
    try {
      await removeMutation.mutateAsync(member.userId)
      toastSuccess('projects.toast.memberRemoved')
      onOpenChange(false)
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.members.removeTitle')}
      description={t('projects.members.removeDescription', {
        name: member.name,
        email: member.email,
      })}
      confirmLabel={t('projects.members.remove')}
      confirmVariant="destructive"
      isPending={removeMutation.isPending}
      onConfirm={() => {
        void handleRemove()
      }}
    />
  )
}

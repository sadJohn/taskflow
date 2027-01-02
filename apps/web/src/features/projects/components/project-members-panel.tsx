import { zodResolver } from '@hookform/resolvers/zod'
import type { ProjectDto, ProjectMemberDto } from '@repo/shared'
import { Crown, Loader2, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { UserAvatar } from '@/components/user-avatar'
import { useIsUserOnline, usePresenceSync } from '@/features/presence/presence-query'
import type { TranslationKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { listItemVariants } from '@/lib/motion'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  useAddProjectMember,
  useProjectMembers,
  useTransferProjectOwnership,
} from '../project-hooks'
import {
  type ProjectMemberFormValues,
  projectMemberFormSchema,
  toAddProjectMemberInput,
} from '../project-member-form'
import { ProjectMemberRemoveDialog } from './project-member-remove-dialog'

interface MemberRowProps {
  member: ProjectMemberDto
  isOwner: boolean
  onRemove: (member: ProjectMemberDto) => void
  onTransfer: (member: ProjectMemberDto) => void
}

function MemberRow({ member, isOwner, onRemove, onTransfer }: MemberRowProps) {
  const { t } = useTranslation()
  const online = useIsUserOnline(member.userId)

  return (
    <motion.li
      layout="position"
      variants={listItemVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className="flex items-center justify-between gap-3 px-3 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <UserAvatar name={member.name} imageUrl={member.imageUrl} size="md" online={online} />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{member.name}</div>
          <div className="truncate text-xs text-muted-foreground">{member.email}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge variant={member.role === 'owner' ? 'default' : 'secondary'}>
          {t(`projects.role.${member.role}`)}
        </Badge>
        {isOwner && member.role !== 'owner' ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('projects.members.transferOwnership')}
              title={t('projects.members.transferOwnership')}
              onClick={() => onTransfer(member)}
            >
              <Crown className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('projects.members.remove')}
              onClick={() => onRemove(member)}
            >
              <Trash2 className="size-4" />
            </Button>
          </>
        ) : null}
      </div>
    </motion.li>
  )
}

export function ProjectMembersPanel({ project }: { project: ProjectDto }) {
  const { t } = useTranslation()
  const isOwner = project.role === 'owner'
  const membersQuery = useProjectMembers(project.id)
  const addMutation = useAddProjectMember(project.id)
  const transferMutation = useTransferProjectOwnership(project.id)
  const [removingMember, setRemovingMember] = useState<ProjectMemberDto | null>(null)
  const [transferTarget, setTransferTarget] = useState<ProjectMemberDto | null>(null)

  const form = useForm<ProjectMemberFormValues>({
    resolver: zodResolver(projectMemberFormSchema),
    defaultValues: { email: '' },
  })
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = form

  const onSubmit = handleSubmit(async (values) => {
    try {
      await addMutation.mutateAsync(toAddProjectMemberInput(values))
      toastSuccess('projects.toast.memberAdded')
      reset()
    } catch (error) {
      // 失败时保留输入内容以便重试
      toastError(error)
    }
  })

  const handleTransfer = async () => {
    if (!transferTarget) return
    try {
      await transferMutation.mutateAsync({ userId: transferTarget.userId })
      toastSuccess('projects.toast.ownerTransferred')
      setTransferTarget(null)
    } catch (error) {
      toastError(error)
    }
  }

  const isAdding = isSubmitting || addMutation.isPending
  const members = membersQuery.data ?? []
  usePresenceSync(members.map((member) => member.userId))

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('projects.members.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {isOwner ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={onSubmit} noValidate>
            <div className="grid min-w-56 flex-1 gap-1.5">
              <Label htmlFor={`project-member-email-${project.id}`}>
                {t('projects.members.addLabel')}
              </Label>
              <Input
                id={`project-member-email-${project.id}`}
                type="email"
                placeholder={t('projects.members.emailPlaceholder')}
                {...register('email')}
              />
              {errors.email?.message ? (
                <p className="text-xs text-destructive" role="alert">
                  {t(errors.email.message as TranslationKey)}
                </p>
              ) : null}
            </div>
            <Button type="submit" disabled={isAdding}>
              {isAdding ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('projects.members.add')}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">{t('projects.members.ownerHint')}</p>
        )}

        {membersQuery.isPending ? (
          <DelayedSkeleton pending={membersQuery.isPending} className="space-y-2">
            {[0, 1].map((index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </DelayedSkeleton>
        ) : membersQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-destructive" role="alert">
              {membersQuery.error instanceof ApiError
                ? membersQuery.error.message
                : t('common.internal_error')}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                void membersQuery.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <ul className="divide-y rounded-md border">
            <AnimatePresence mode="popLayout">
              {members.map((member) => (
                <MemberRow
                  key={member.userId}
                  member={member}
                  isOwner={isOwner}
                  onRemove={setRemovingMember}
                  onTransfer={setTransferTarget}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </CardContent>

      {transferTarget ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setTransferTarget(null)
          }}
          title={t('projects.members.transferConfirmTitle')}
          description={t('projects.members.transferConfirmDescription', {
            name: transferTarget.name,
          })}
          confirmLabel={t('projects.members.transferOwnership')}
          isPending={transferMutation.isPending}
          onConfirm={() => {
            void handleTransfer()
          }}
        />
      ) : null}

      {removingMember ? (
        <ProjectMemberRemoveDialog
          project={project}
          member={removingMember}
          open
          onOpenChange={(open) => {
            if (!open) setRemovingMember(null)
          }}
        />
      ) : null}
    </Card>
  )
}

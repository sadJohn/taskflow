import type { OrganizationDto, OrganizationMemberDto } from '@repo/shared'
import { useNavigate } from '@tanstack/react-router'
import { CalendarClock, Crown, LogOut, Trash2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { UserAvatar } from '@/components/user-avatar'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { ApiError } from '@/lib/api-error'
import { listItemVariants } from '@/lib/motion'
import { toastError, toastSuccess } from '@/lib/utils'
import {
  useLeaveOrganization,
  useOrganizationMembers,
  useRemoveOrganizationMember,
  useTransferOrganizationOwnership,
} from '../organization-hooks'

interface MemberRowProps {
  member: OrganizationMemberDto
  canManage: boolean
  onRemove: (member: OrganizationMemberDto) => void
  onTransfer: (member: OrganizationMemberDto) => void
}

function MemberRow({ member, canManage, onRemove, onTransfer }: MemberRowProps) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const isOwnerMember = member.role === 'owner'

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
        <UserAvatar name={member.name} imageUrl={member.imageUrl} size="md" />
        <div className="min-w-0">
          <div className="truncate text-sm font-medium">{member.name}</div>
          <div className="truncate text-xs text-muted-foreground">{member.email}</div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarClock className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {t('organizations.members.joinedAt')} {formatDateTime(member.joinedAt, language)}
            </span>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Badge variant={isOwnerMember ? 'default' : 'secondary'}>
          {t(`organizations.role.${member.role}`)}
        </Badge>
        {canManage && !isOwnerMember ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('organizations.members.transfer')}
              title={t('organizations.members.transfer')}
              onClick={() => onTransfer(member)}
            >
              <Crown className="size-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('organizations.members.remove')}
              title={t('organizations.members.remove')}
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

export function OrganizationMembersPanel({ organization }: { organization: OrganizationDto }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isOwner = organization.role === 'owner'
  const membersQuery = useOrganizationMembers(organization.id)
  const removeMutation = useRemoveOrganizationMember(organization.id)
  const transferMutation = useTransferOrganizationOwnership(organization.id)
  const leaveMutation = useLeaveOrganization(organization.id)
  const [removingMember, setRemovingMember] = useState<OrganizationMemberDto | null>(null)
  const [transferTarget, setTransferTarget] = useState<OrganizationMemberDto | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)

  const members = membersQuery.data ?? []

  const handleRemove = async () => {
    if (!removingMember) return
    try {
      await removeMutation.mutateAsync(removingMember.userId)
      toastSuccess('organizations.toast.memberRemoved')
      setRemovingMember(null)
    } catch (error) {
      toastError(error)
    }
  }

  const handleTransfer = async () => {
    if (!transferTarget) return
    try {
      await transferMutation.mutateAsync({ userId: transferTarget.userId })
      toastSuccess('organizations.toast.transferred')
      setTransferTarget(null)
    } catch (error) {
      toastError(error)
    }
  }

  const handleLeave = async () => {
    try {
      await leaveMutation.mutateAsync()
      toastSuccess('organizations.toast.left')
      setLeaveOpen(false)
      void navigate({ to: '/organizations' })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">{t('organizations.members.title')}</CardTitle>
        {isOwner ? null : (
          <Button variant="outline" size="sm" onClick={() => setLeaveOpen(true)}>
            <LogOut className="size-4" />
            {t('organizations.members.leave')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {membersQuery.isPending ? (
          <DelayedSkeleton pending={membersQuery.isPending} className="space-y-2">
            {[0, 1].map((index) => (
              <Skeleton key={index} className="h-14 w-full" />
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
                  canManage={isOwner}
                  onRemove={setRemovingMember}
                  onTransfer={setTransferTarget}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </CardContent>

      {removingMember ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setRemovingMember(null)
          }}
          title={t('organizations.members.removeTitle')}
          description={t('organizations.members.removeDescription', {
            name: removingMember.name,
            email: removingMember.email,
          })}
          confirmLabel={t('organizations.members.remove')}
          confirmVariant="destructive"
          isPending={removeMutation.isPending}
          onConfirm={() => {
            void handleRemove()
          }}
        />
      ) : null}

      {transferTarget ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setTransferTarget(null)
          }}
          title={t('organizations.members.transferTitle')}
          description={t('organizations.members.transferDescription', {
            name: transferTarget.name,
          })}
          confirmLabel={t('organizations.members.transferConfirm')}
          isPending={transferMutation.isPending}
          onConfirm={() => {
            void handleTransfer()
          }}
        />
      ) : null}

      {leaveOpen && !isOwner ? (
        <ConfirmDialog
          open
          onOpenChange={setLeaveOpen}
          title={t('organizations.members.leaveTitle')}
          description={t('organizations.members.leaveDescription', { name: organization.name })}
          confirmLabel={t('organizations.members.leaveConfirm')}
          confirmVariant="destructive"
          isPending={leaveMutation.isPending}
          onConfirm={() => {
            void handleLeave()
          }}
        />
      ) : null}
    </Card>
  )
}

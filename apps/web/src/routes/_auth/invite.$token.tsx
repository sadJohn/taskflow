import type { OrganizationInvitationPreviewDto } from '@repo/shared'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Loader2, MailX, Users } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import {
  useAcceptOrganizationInvitation,
  useOrganizationInvitationPreview,
} from '@/features/organizations/organization-hooks'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import type { TranslationKey } from '@/i18n'
import { isApiErrorStatus } from '@/lib/api-error'
import { toastError, toastSuccess } from '@/lib/utils'

export const Route = createFileRoute('/_auth/invite/$token')({
  component: InvitePage,
})

type InvitationEndedStatus = Exclude<OrganizationInvitationPreviewDto['status'], 'pending'>

const ENDED_STATUS_MESSAGE_KEYS: Record<
  InvitationEndedStatus,
  { title: TranslationKey; description: TranslationKey }
> = {
  expired: {
    title: 'organizations.invite.status.expired.title',
    description: 'organizations.invite.status.expired.description',
  },
  accepted: {
    title: 'organizations.invite.status.accepted.title',
    description: 'organizations.invite.status.accepted.description',
  },
  revoked: {
    title: 'organizations.invite.status.revoked.title',
    description: 'organizations.invite.status.revoked.description',
  },
}

function InviteMessageCard({ title, description }: { title: string; description: string }) {
  const { t } = useTranslation()

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader className="gap-3">
          <div className="flex size-12 items-center justify-center rounded-full bg-muted">
            <MailX className="size-6 text-muted-foreground" />
          </div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-end">
          <Link to="/organizations" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft className="size-4" />
            {t('organizations.invite.back')}
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}

function InvitePage() {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const { token } = Route.useParams()
  const navigate = useNavigate()
  const previewQuery = useOrganizationInvitationPreview(token)
  const acceptMutation = useAcceptOrganizationInvitation()

  const handleAccept = async () => {
    try {
      const organization = await acceptMutation.mutateAsync(token)
      toastSuccess('organizations.toast.invitationAccepted')
      void navigate({ to: '/organizations/$orgId', params: { orgId: organization.id } })
    } catch (error) {
      toastError(error)
      // 邀请在打开页面后被撤销/过期/他人接受：重新拉取预览以展示对应状态或统一错误态
      if (isApiErrorStatus(error, 404)) {
        void previewQuery.refetch()
      }
    }
  }

  if (previewQuery.isPending) {
    return (
      <DelayedSkeleton pending={previewQuery.isPending} className="mx-auto max-w-xl space-y-4">
        <Skeleton className="h-40 w-full" />
      </DelayedSkeleton>
    )
  }

  if (previewQuery.isError) {
    return (
      <InviteMessageCard
        title={t('organizations.invite.invalidTitle')}
        description={t('organizations.invite.invalidDescription')}
      />
    )
  }

  const preview = previewQuery.data
  if (!preview) return null

  if (preview.status !== 'pending') {
    const messageKeys = ENDED_STATUS_MESSAGE_KEYS[preview.status]
    return (
      <InviteMessageCard title={t(messageKeys.title)} description={t(messageKeys.description)} />
    )
  }

  const inviterName = preview.inviterName ?? t('organizations.invite.someone')

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader className="gap-3">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10">
            <Users className="size-6 text-primary" />
          </div>
          <CardTitle>
            {t('organizations.invite.title', {
              inviter: inviterName,
              organization: preview.organizationName,
            })}
          </CardTitle>
          <CardDescription>
            {t('organizations.invite.expiresAt', {
              date: formatDateTime(preview.expiresAt, language),
            })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-end gap-2">
          <Link to="/organizations" className={buttonVariants({ variant: 'outline' })}>
            {t('organizations.invite.back')}
          </Link>
          <Button
            onClick={() => {
              void handleAccept()
            }}
            disabled={acceptMutation.isPending}
          >
            {acceptMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('organizations.invite.accept')}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

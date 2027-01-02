import type { OrganizationDto, OrganizationInvitationDto } from '@repo/shared'
import { Copy, Link2, Loader2, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { formatDateTime } from '@/features/tasks/task-format'
import { useLanguage } from '@/hooks/use-language'
import { ApiError } from '@/lib/api-error'
import { toastError, toastSuccess } from '@/lib/utils'
import { buildInvitationLink } from '../organization-form'
import {
  useCreateOrganizationInvitation,
  useOrganizationInvitations,
  useRevokeOrganizationInvitation,
} from '../organization-hooks'

async function copyToClipboard(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** 仅组织所有者可见的邀请管理面板；非 owner 直接不渲染，避免误触发仅 owner 可用的查询 */
export function OrganizationInvitationsPanel({ organization }: { organization: OrganizationDto }) {
  if (organization.role !== 'owner') return null
  return <OwnerInvitationsPanel organizationId={organization.id} />
}

function OwnerInvitationsPanel({ organizationId }: { organizationId: string }) {
  const { t } = useTranslation()
  const { language } = useLanguage()
  const createMutation = useCreateOrganizationInvitation(organizationId)
  const revokeMutation = useRevokeOrganizationInvitation(organizationId)
  const invitationsQuery = useOrganizationInvitations(organizationId)
  const [createdInvitation, setCreatedInvitation] = useState<OrganizationInvitationDto | null>(null)

  const invitations = invitationsQuery.data ?? []
  const createdLink = createdInvitation
    ? buildInvitationLink(window.location.origin, createdInvitation.token)
    : null

  const handleGenerate = async () => {
    try {
      const invitation = await createMutation.mutateAsync()
      setCreatedInvitation(invitation)
      toastSuccess('organizations.toast.invitationCreated')
    } catch (error) {
      toastError(error)
    }
  }

  const handleCopy = async (token: string) => {
    const copied = await copyToClipboard(buildInvitationLink(window.location.origin, token))
    if (copied) {
      toastSuccess('organizations.invitations.copied')
    } else {
      toastError('organizations.invitations.copyFailed')
    }
  }

  const handleRevoke = async (invitationId: string) => {
    try {
      await revokeMutation.mutateAsync(invitationId)
      setCreatedInvitation((current) => (current?.id === invitationId ? null : current))
      toastSuccess('organizations.toast.invitationRevoked')
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle className="text-base">{t('organizations.invitations.title')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('organizations.invitations.hint')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <Button
            onClick={() => {
              void handleGenerate()
            }}
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Link2 className="size-4" />
            )}
            {t('organizations.invitations.generate')}
          </Button>

          {createdInvitation && createdLink ? (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                {t('organizations.invitations.generatedLink')}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  readOnly
                  value={createdLink}
                  aria-label={t('organizations.invitations.generatedLink')}
                  className="min-w-48 flex-1 font-mono text-xs"
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void handleCopy(createdInvitation.token)
                  }}
                >
                  <Copy className="size-4" />
                  {t('organizations.invitations.copy')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium text-muted-foreground">
            {t('organizations.invitations.pendingTitle')}
          </h3>
          {invitationsQuery.isPending ? (
            <DelayedSkeleton pending={invitationsQuery.isPending} className="space-y-2">
              {[0, 1].map((index) => (
                <Skeleton key={index} className="h-14 w-full" />
              ))}
            </DelayedSkeleton>
          ) : invitationsQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-destructive" role="alert">
                {invitationsQuery.error instanceof ApiError
                  ? invitationsQuery.error.message
                  : t('common.internal_error')}
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  void invitationsQuery.refetch()
                }}
              >
                {t('common.retry')}
              </Button>
            </div>
          ) : invitations.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('organizations.invitations.empty')}</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {invitations.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 space-y-0.5 text-xs text-muted-foreground">
                    <div>
                      {t('organizations.invitations.createdAt')}
                      {': '}
                      {formatDateTime(invitation.createdAt, language)}
                    </div>
                    <div>
                      {t('organizations.invitations.expiresAt')}
                      {': '}
                      {formatDateTime(invitation.expiresAt, language)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void handleCopy(invitation.token)
                      }}
                    >
                      <Copy className="size-4" />
                      {t('organizations.invitations.copy')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={revokeMutation.isPending}
                      onClick={() => {
                        void handleRevoke(invitation.id)
                      }}
                    >
                      <Trash2 className="size-4" />
                      {t('organizations.invitations.revoke')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

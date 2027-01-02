import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { OrganizationFormDialog } from '@/features/organizations/components/organization-form-dialog'
import { OrganizationInvitationsPanel } from '@/features/organizations/components/organization-invitations-panel'
import { OrganizationMembersPanel } from '@/features/organizations/components/organization-members-panel'
import { useDeleteOrganization, useOrganization } from '@/features/organizations/organization-hooks'
import { ApiError, isApiErrorStatus } from '@/lib/api-error'
import { toastError, toastSuccess } from '@/lib/utils'

export const Route = createFileRoute('/_auth/organizations/$orgId')({
  component: OrganizationDetailPage,
})

function OrganizationDetailPage() {
  const { t } = useTranslation()
  const { orgId } = Route.useParams()
  const navigate = useNavigate()
  const organizationQuery = useOrganization(orgId)
  const deleteMutation = useDeleteOrganization()
  const [editOpen, setEditOpen] = useState(false)
  const [dissolveOpen, setDissolveOpen] = useState(false)

  if (organizationQuery.isPending) {
    return (
      <DelayedSkeleton pending={organizationQuery.isPending} className="space-y-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </DelayedSkeleton>
    )
  }

  if (organizationQuery.isError) {
    const notFound = isApiErrorStatus(organizationQuery.error, 404)
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            {t(notFound ? 'organizations.detail.notFound' : 'organizations.loadError')}
          </CardTitle>
          {notFound ? null : (
            <CardDescription role="alert">
              {organizationQuery.error instanceof ApiError
                ? organizationQuery.error.message
                : t('common.internal_error')}
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex gap-2">
          <Link to="/organizations" className={buttonVariants({ variant: 'outline' })}>
            <ArrowLeft className="size-4" />
            {t('organizations.detail.back')}
          </Link>
          {notFound ? null : (
            <Button
              variant="outline"
              onClick={() => {
                void organizationQuery.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          )}
        </CardContent>
      </Card>
    )
  }

  const organization = organizationQuery.data
  if (!organization) return null
  const isOwner = organization.role === 'owner'

  const handleDissolve = async () => {
    try {
      await deleteMutation.mutateAsync(organization.id)
      toastSuccess('organizations.toast.deleted')
      setDissolveOpen(false)
      void navigate({ to: '/organizations' })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <div className="space-y-4">
      <Link
        to="/organizations"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {t('organizations.detail.back')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight wrap-break-word">
            {organization.name}
          </h1>
          <Badge variant={isOwner ? 'default' : 'secondary'}>
            {t(`organizations.role.${organization.role}`)}
          </Badge>
        </div>
        {isOwner ? (
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" />
              {t('organizations.detail.edit')}
            </Button>
            <Button variant="outline" onClick={() => setDissolveOpen(true)}>
              <Trash2 className="size-4" />
              {t('organizations.detail.dissolve')}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardContent className="space-y-2 p-4">
              <h2 className="text-sm font-medium text-muted-foreground">
                {t('organizations.form.description')}
              </h2>
              <p className="text-sm whitespace-pre-wrap">
                {organization.description ?? t('organizations.noDescription')}
              </p>
            </CardContent>
          </Card>

          {isOwner ? <OrganizationInvitationsPanel organization={organization} /> : null}
        </div>

        <div className="space-y-4">
          <OrganizationMembersPanel organization={organization} />
        </div>
      </div>

      {isOwner ? (
        <>
          <OrganizationFormDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            organization={organization}
          />
          <ConfirmDialog
            open={dissolveOpen}
            onOpenChange={setDissolveOpen}
            title={t('organizations.dissolve.title')}
            description={t('organizations.dissolve.description', { name: organization.name })}
            confirmLabel={t('organizations.dissolve.confirm')}
            confirmVariant="destructive"
            isPending={deleteMutation.isPending}
            onConfirm={() => {
              void handleDissolve()
            }}
          />
        </>
      ) : null}
    </div>
  )
}

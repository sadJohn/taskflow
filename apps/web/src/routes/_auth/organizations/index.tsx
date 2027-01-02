import { createFileRoute, Link } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { OrganizationFormDialog } from '@/features/organizations/components/organization-form-dialog'
import { useOrganizations } from '@/features/organizations/organization-hooks'
import { ApiError } from '@/lib/api-error'
import { listItemVariants } from '@/lib/motion'

export const Route = createFileRoute('/_auth/organizations/')({
  component: OrganizationsPage,
})

function OrganizationsPage() {
  const { t } = useTranslation()
  const [createOpen, setCreateOpen] = useState(false)
  const { data, isPending, isError, error, refetch } = useOrganizations()
  const organizations = data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{t('organizations.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('organizations.description')}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          {t('organizations.create')}
        </Button>
      </div>

      {isPending ? (
        <DelayedSkeleton pending={isPending} className="space-y-3">
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </DelayedSkeleton>
      ) : isError ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('organizations.loadError')}</CardTitle>
            <CardDescription role="alert">
              {error instanceof ApiError ? error.message : t('common.internal_error')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => {
                void refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          </CardContent>
        </Card>
      ) : organizations.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('organizations.empty.title')}</CardTitle>
            <CardDescription>{t('organizations.empty.hint')}</CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div className="space-y-3">
          <AnimatePresence mode="popLayout">
            {organizations.map((organization) => (
              <motion.div
                key={organization.id}
                layout="position"
                variants={listItemVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
              >
                <Card className="flex flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      to="/organizations/$orgId"
                      params={{ orgId: organization.id }}
                      className="min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
                    >
                      {organization.name}
                    </Link>
                    <Badge
                      variant={organization.role === 'owner' ? 'default' : 'secondary'}
                      className="shrink-0"
                    >
                      {t(`organizations.role.${organization.role}`)}
                    </Badge>
                  </div>
                  <p className="line-clamp-2 text-sm text-muted-foreground">
                    {organization.description ?? t('organizations.noDescription')}
                  </p>
                </Card>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      <OrganizationFormDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}

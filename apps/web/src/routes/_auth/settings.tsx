import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/features/auth/auth-hooks'
import { SettingsDangerCard } from '@/features/settings/components/settings-danger-card'
import { SettingsPasswordCard } from '@/features/settings/components/settings-password-card'
import { SettingsProfileCard } from '@/features/settings/components/settings-profile-card'

export const Route = createFileRoute('/_auth/settings')({
  component: SettingsPage,
})

function SettingsPage() {
  const { t } = useTranslation()
  const session = useSession()

  if (session.isPending) {
    return (
      <DelayedSkeleton pending={session.isPending} className="space-y-4">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-72 w-full" />
      </DelayedSkeleton>
    )
  }

  if (!session.data) return null

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('settings.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('settings.description')}</p>
      </div>
      <SettingsProfileCard profile={session.data} />
      <SettingsPasswordCard hasPassword={session.data.hasPassword} />
      <SettingsDangerCard email={session.data.email} />
    </div>
  )
}

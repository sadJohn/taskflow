import { Link } from '@tanstack/react-router'
import { Bell } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useUnreadNotificationCount } from '../notification-hooks'

export function NotificationBell() {
  const { t } = useTranslation()
  const { data } = useUnreadNotificationCount()
  const count = data?.count ?? 0

  return (
    <Link
      to="/notifications"
      aria-label={t('notifications.bellLabel')}
      className="relative inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <Bell className="size-4" />
      {count > 0 ? (
        <span className="absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-medium text-destructive-foreground">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  )
}

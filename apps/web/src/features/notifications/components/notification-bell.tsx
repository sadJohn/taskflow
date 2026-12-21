import { Link } from '@tanstack/react-router'
import { Bell } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUnreadNotificationCount } from '../notification-hooks'

export function NotificationBell() {
  const { t } = useTranslation()
  const { data } = useUnreadNotificationCount()
  const count = data?.count ?? 0

  return (
    <Link
      to="/notifications"
      aria-label={t('notifications.bellLabel')}
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon' }),
        'relative text-muted-foreground hover:text-foreground',
      )}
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

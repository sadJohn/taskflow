import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '@/components/layout/language-switch'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { UserMenu } from '@/components/layout/user-menu'
import { buttonVariants } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/features/auth/auth-hooks'
import { NotificationBell } from '@/features/notifications/components/notification-bell'

export function AppHeader() {
  const { t } = useTranslation()
  const session = useSession()

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
        <div className="flex items-center gap-4">
          <Link to="/" className="text-base font-semibold">
            {t('app.name')}
          </Link>
          {session.data ? (
            <>
              <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">
                {t('nav.dashboard')}
              </Link>
              <Link to="/tasks" className="text-sm text-muted-foreground hover:text-foreground">
                {t('nav.tasks')}
              </Link>
              <Link to="/projects" className="text-sm text-muted-foreground hover:text-foreground">
                {t('nav.projects')}
              </Link>
              <Link to="/ai" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                {t('nav.ai')}
              </Link>
            </>
          ) : session.isPending ? null : (
            <Link to="/support" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {t('nav.support')}
            </Link>
          )}
        </div>
        <div className="flex items-center gap-2">
          {session.data ? <NotificationBell /> : null}
          <LanguageSwitch />
          <ThemeToggle />
          {session.isPending ? (
            <Skeleton className="h-8 w-24" />
          ) : session.data ? (
            <UserMenu user={session.data} />
          ) : (
            <>
              <Link to="/login" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                {t('auth.login.submit')}
              </Link>
              <Link to="/register" className={buttonVariants({ size: 'sm' })}>
                {t('auth.register.submit')}
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  )
}

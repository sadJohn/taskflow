import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '@/components/layout/language-switch'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { UserMenu } from '@/components/layout/user-menu'
import { buttonVariants } from '@/components/ui/button'
import { DelayedSkeleton, Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/features/auth/auth-hooks'
import { NotificationBell } from '@/features/notifications/components/notification-bell'
import { cn } from '@/lib/utils'

// 滚动方向判定阈值，避免细微滚动造成顶部栏频繁抖动
const SCROLL_DELTA_THRESHOLD = 8
// 接近页面顶部时始终显示顶部栏
const SCROLL_SHOW_OFFSET = 64

export function AppHeader() {
  const { t } = useTranslation()
  const session = useSession()
  const [hidden, setHidden] = useState(false)
  const lastScrollYRef = useRef(0)

  useEffect(() => {
    lastScrollYRef.current = window.scrollY

    const handleScroll = () => {
      const currentY = window.scrollY
      const delta = currentY - lastScrollYRef.current
      if (Math.abs(delta) < SCROLL_DELTA_THRESHOLD) return

      lastScrollYRef.current = currentY
      if (currentY <= SCROLL_SHOW_OFFSET) {
        setHidden(false)
      } else {
        setHidden(delta > 0)
      }
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b bg-background transition-transform duration-300 ease-out will-change-transform',
        hidden ? '-translate-y-full' : 'translate-y-0',
      )}
    >
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-5">
        <div className="flex items-center gap-4">
          <Link to="/" className="text-base font-semibold">
            {t('app.name')}
          </Link>
          {session.data ? (
            <>
              <Link to="/tasks" className="text-sm text-muted-foreground hover:text-foreground">
                {t('nav.tasks')}
              </Link>
              <Link to="/projects" className="text-sm text-muted-foreground hover:text-foreground">
                {t('nav.projects')}
              </Link>
              <Link
                to="/organizations"
                className="text-sm text-muted-foreground hover:text-foreground"
              >
                {t('nav.organizations')}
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
            <DelayedSkeleton pending={session.isPending} className="h-8 w-24">
              <Skeleton className="h-8 w-24" />
            </DelayedSkeleton>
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

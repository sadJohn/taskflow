import { Link } from '@tanstack/react-router'
import { Bell } from 'lucide-react'
import { AnimatePresence, motion, useAnimationControls, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AnimatedNumber } from '@/components/animated-number'
import { buttonVariants } from '@/components/ui/button'
import { MOTION_EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'
import { useUnreadNotificationCount } from '../notification-hooks'
import { useNotificationArrivalVersion } from '../notification-realtime'

export function NotificationBell() {
  const { t } = useTranslation()
  const { data } = useUnreadNotificationCount()
  const count = data?.count ?? 0
  const arrivalVersion = useNotificationArrivalVersion()
  const shouldReduceMotion = useReducedMotion()
  const bellControls = useAnimationControls()
  const badgeControls = useAnimationControls()
  const prevArrivalRef = useRef(arrivalVersion)
  const prevCountRef = useRef(count)

  useEffect(() => {
    const arrived = arrivalVersion !== prevArrivalRef.current
    const increased = count > prevCountRef.current
    prevArrivalRef.current = arrivalVersion
    prevCountRef.current = count
    if (!arrived && !increased) return
    if (shouldReduceMotion) return

    void bellControls.start({
      rotate: arrived ? [0, -12, 10, -8, 6, 0] : [0, -8, 8, 0],
      transition: { duration: arrived ? 0.55 : 0.35 },
    })
    void badgeControls.start({
      scale: [1, 1.25, 1],
      transition: { duration: 0.3 },
    })
  }, [arrivalVersion, count, shouldReduceMotion, bellControls, badgeControls])

  return (
    <Link
      to="/notifications"
      aria-label={t('notifications.bellLabel')}
      className={cn(
        buttonVariants({ variant: 'ghost', size: 'icon' }),
        'relative text-muted-foreground hover:text-foreground',
      )}
    >
      <motion.span animate={bellControls} className="inline-flex">
        <Bell className="size-4" />
      </motion.span>
      <AnimatePresence initial={false}>
        {count > 0 ? (
          <motion.span
            key="badge"
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ duration: 0.15, ease: MOTION_EASE }}
            className="absolute -top-0.5 -right-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-medium text-destructive-foreground"
          >
            <motion.span animate={badgeControls} className="inline-flex">
              <AnimatedNumber value={count > 99 ? '99+' : count} />
            </motion.span>
          </motion.span>
        ) : null}
      </AnimatePresence>
    </Link>
  )
}

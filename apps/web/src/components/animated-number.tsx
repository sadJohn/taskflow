import { AnimatePresence, motion } from 'motion/react'
import { MOTION_EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

interface AnimatedNumberProps {
  value: number | string
  className?: string
}

export function AnimatedNumber({ value, className }: AnimatedNumberProps) {
  const display = String(value)
  return (
    <span className={cn('inline-flex overflow-hidden', className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={display}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -8, opacity: 0 }}
          transition={{ duration: 0.15, ease: MOTION_EASE }}
          className="inline-flex"
        >
          {display}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

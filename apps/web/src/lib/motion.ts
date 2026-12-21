import type { Transition, Variants } from 'motion/react'

export const MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

const listItemTransition: Transition = { duration: 0.18, ease: MOTION_EASE }
const listItemExitTransition: Transition = { duration: 0.14, ease: MOTION_EASE }

export const listItemVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: listItemTransition },
  exit: { opacity: 0, y: -8, transition: listItemExitTransition },
}

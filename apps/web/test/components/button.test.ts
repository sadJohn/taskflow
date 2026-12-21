import { describe, expect, it } from 'vitest'
import { buttonVariants } from '@/components/ui/button'

describe('buttonVariants', () => {
  it('普通按钮仅点击时缩放，图标按钮额外有悬浮反馈', () => {
    const classes = buttonVariants()
    expect(classes).not.toContain('hover:scale')
    expect(classes).toContain('motion-safe:active:scale-[0.95]')
    expect(classes).toContain('transition-[color,background-color,border-color,opacity,transform]')

    const iconClasses = buttonVariants({ size: 'icon' })
    expect(iconClasses).toContain('motion-safe:hover:scale-110')
    expect(iconClasses).toContain('motion-safe:active:scale-[0.95]')
  })
})

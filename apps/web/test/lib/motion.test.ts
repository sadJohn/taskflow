import { describe, expect, it } from 'vitest'
import { listItemVariants, MOTION_EASE } from '@/lib/motion'

describe('motion presets', () => {
  it('列表项包含进入与退出状态且使用统一缓动', () => {
    expect(MOTION_EASE).toEqual([0.22, 1, 0.36, 1])
    expect(listItemVariants.hidden).toMatchObject({ opacity: 0, y: 8 })
    expect(listItemVariants.visible).toMatchObject({ opacity: 1, y: 0 })
    expect(listItemVariants.exit).toMatchObject({ opacity: 0, y: -8 })
  })
})

import { describe, expect, it } from 'vitest'
import {
  clampCropOffset,
  clampCropState,
  computeCropLayout,
  validateAvatarFile,
} from '@/features/settings/avatar-image'

describe('头像裁剪计算', () => {
  it('按最短边铺满视口并居中绘制', () => {
    expect(computeCropLayout(400, 400, 288, { zoom: 1, offsetX: 0, offsetY: 0 })).toEqual({
      scale: 0.72,
      drawWidth: 288,
      drawHeight: 288,
      drawX: 0,
      drawY: 0,
    })

    const wide = computeCropLayout(800, 400, 288, { zoom: 1, offsetX: 0, offsetY: 0 })
    expect(wide.scale).toBeCloseTo(0.72)
    expect(wide.drawWidth).toBeCloseTo(576)
    expect(wide.drawHeight).toBeCloseTo(288)
    expect(wide.drawX).toBeCloseTo(-144)
    expect(wide.drawY).toBeCloseTo(0)
  })

  it('偏移量不超出图片边界，缩放限制在 1–3 倍', () => {
    expect(clampCropOffset(500, 576, 288)).toBe(144)
    expect(clampCropOffset(-500, 576, 288)).toBe(-144)
    expect(clampCropOffset(50, 288, 288)).toBe(0)

    const clamped = clampCropState(800, 400, 288, { zoom: 10, offsetX: 9999, offsetY: -9999 })
    expect(clamped.zoom).toBe(3)
    expect(clamped.offsetX).toBe(720)
    expect(clamped.offsetY).toBe(-288)

    const zoomedOut = clampCropState(800, 400, 288, { zoom: 0.2, offsetX: 0, offsetY: 0 })
    expect(zoomedOut.zoom).toBe(1)
  })
})

describe('validateAvatarFile', () => {
  it('校验头像文件类型与大小', () => {
    expect(validateAvatarFile(new File(['x'], 'a.txt', { type: 'text/plain' }))).toBe(
      'settings.avatar.validation.type',
    )
    expect(
      validateAvatarFile(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }),
      ),
    ).toBe('settings.avatar.validation.size')
    expect(validateAvatarFile(new File(['x'], 'a.png', { type: 'image/png' }))).toBeNull()
  })
})

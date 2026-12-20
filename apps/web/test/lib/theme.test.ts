import { describe, expect, it } from 'vitest'
import {
  applyThemeToDocument,
  nextThemePreference,
  readStoredThemePreference,
  resolveEffectiveTheme,
  resolveThemePreference,
  writeStoredThemePreference,
} from '@/lib/theme'

describe('theme', () => {
  it('非法偏好回退 system，三态循环切换', () => {
    expect(resolveThemePreference('dark')).toBe('dark')
    expect(resolveThemePreference('neon')).toBe('system')
    expect(nextThemePreference('light')).toBe('dark')
    expect(nextThemePreference('dark')).toBe('system')
    expect(nextThemePreference('system')).toBe('light')
  })

  it('system 跟随系统配色', () => {
    expect(resolveEffectiveTheme('light', true)).toBe('light')
    expect(resolveEffectiveTheme('dark', false)).toBe('dark')
    expect(resolveEffectiveTheme('system', true)).toBe('dark')
    expect(resolveEffectiveTheme('system', false)).toBe('light')
  })

  it('存储读取异常时回退 system', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
      setItem: () => {},
    }
    expect(readStoredThemePreference(broken)).toBe('system')
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    }
    writeStoredThemePreference('dark', storage)
    expect(readStoredThemePreference(storage)).toBe('dark')
  })

  it('applyThemeToDocument 切换 dark class 与 color-scheme', () => {
    applyThemeToDocument('dark', document.documentElement)
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.style.colorScheme).toBe('dark')
    applyThemeToDocument('light', document.documentElement)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.style.colorScheme).toBe('light')
  })
})

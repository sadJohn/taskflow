import { useEffect, useState } from 'react'
import { applyThemeToDocument, resolveEffectiveTheme } from '@/lib/theme'
import { useThemeStore } from '@/stores/theme-store'

const DARK_QUERY = '(prefers-color-scheme: dark)'

export function useSystemPrefersDark(): boolean {
  const [prefersDark, setPrefersDark] = useState(() => window.matchMedia(DARK_QUERY).matches)

  useEffect(() => {
    const mediaQuery = window.matchMedia(DARK_QUERY)
    const handleChange = (event: MediaQueryListEvent) => setPrefersDark(event.matches)
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  return prefersDark
}

export function useTheme() {
  const preference = useThemeStore((state) => state.preference)
  const setPreference = useThemeStore((state) => state.setPreference)
  const prefersDark = useSystemPrefersDark()
  const resolvedTheme = resolveEffectiveTheme(preference, prefersDark)

  useEffect(() => {
    applyThemeToDocument(resolvedTheme)
  }, [resolvedTheme])

  return { preference, resolvedTheme, setPreference }
}

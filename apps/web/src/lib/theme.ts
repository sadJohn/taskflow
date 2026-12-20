export const THEME_STORAGE_KEY = 'taskflow.theme'
export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const

export type ThemePreference = (typeof THEME_PREFERENCES)[number]
export type ResolvedTheme = 'light' | 'dark'

interface ThemeStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function resolveThemePreference(value: unknown): ThemePreference {
  const candidate = typeof value === 'string' ? value.trim() : ''
  return (THEME_PREFERENCES as readonly string[]).includes(candidate)
    ? (candidate as ThemePreference)
    : 'system'
}

export function resolveEffectiveTheme(
  preference: ThemePreference,
  prefersDark: boolean,
): ResolvedTheme {
  if (preference === 'system') {
    return prefersDark ? 'dark' : 'light'
  }
  return preference
}

export function nextThemePreference(preference: ThemePreference): ThemePreference {
  const index = THEME_PREFERENCES.indexOf(preference)
  return THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length] ?? 'system'
}

export function readStoredThemePreference(storage?: ThemeStorage): ThemePreference {
  try {
    const target = storage ?? window.localStorage
    return resolveThemePreference(target.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

export function writeStoredThemePreference(value: ThemePreference, storage?: ThemeStorage): void {
  try {
    const target = storage ?? window.localStorage
    target.setItem(THEME_STORAGE_KEY, value)
  } catch {
    // 存储不可用（隐私模式或配额已满）时仅内存状态生效
  }
}

export function applyThemeToDocument(
  theme: ResolvedTheme,
  root: HTMLElement = document.documentElement,
): void {
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

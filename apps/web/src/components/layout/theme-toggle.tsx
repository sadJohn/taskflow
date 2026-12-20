import { Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useTheme } from '@/hooks/use-theme'
import { nextThemePreference, type ThemePreference } from '@/lib/theme'

const THEME_ICONS: Record<ThemePreference, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
}

export function ThemeToggle() {
  const { t } = useTranslation()
  const { preference, setPreference } = useTheme()
  const Icon = THEME_ICONS[preference]

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t('theme.toggle')}
      title={t(`theme.${preference}`)}
      onClick={() => setPreference(nextThemePreference(preference))}
    >
      <Icon className="size-4" />
    </Button>
  )
}

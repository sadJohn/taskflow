import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/hooks/use-language'

export function LanguageSwitch() {
  const { t } = useTranslation()
  const { language, changeLanguage } = useLanguage()

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t('language.switch')}
      title={language === 'zh-CN' ? t('language.en-US') : t('language.zh-CN')}
      onClick={() => {
        void changeLanguage(language === 'zh-CN' ? 'en-US' : 'zh-CN')
      }}
    >
      <Languages className="size-4" />
    </Button>
  )
}

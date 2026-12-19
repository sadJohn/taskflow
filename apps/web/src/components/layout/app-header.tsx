import { Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/hooks/use-language'

export function AppHeader() {
  const { t } = useTranslation()
  const { language, changeLanguage } = useLanguage()

  return (
    <header className="border-b bg-background">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <span className="text-base font-semibold">{t('app.name')}</span>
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
      </div>
    </header>
  )
}

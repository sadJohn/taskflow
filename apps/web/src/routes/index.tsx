import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { AppShell } from '@/components/layout/app-shell'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

function HomePlaceholder() {
  const { t } = useTranslation()
  return (
    <AppShell>
      <Card>
        <CardHeader>
          <CardTitle>{t('app.name')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('nav.tasks')}</p>
        </CardContent>
      </Card>
    </AppShell>
  )
}

export const Route = createFileRoute('/')({
  component: HomePlaceholder,
})

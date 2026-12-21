import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DeleteAccountDialog } from './delete-account-dialog'

interface SettingsDangerCardProps {
  email: string
}

export function SettingsDangerCard({ email }: SettingsDangerCardProps) {
  const { t } = useTranslation()
  const [dialogOpen, setDialogOpen] = useState(false)

  return (
    <Card className="border-destructive/50">
      <CardHeader>
        <CardTitle className="text-destructive">{t('settings.delete.title')}</CardTitle>
        <CardDescription>{t('settings.delete.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => setDialogOpen(true)}>
          {t('settings.delete.button')}
        </Button>
      </CardContent>
      <DeleteAccountDialog email={email} open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  )
}

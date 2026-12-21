import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { translateKey } from '@/i18n'
import { toastError, toastSuccess } from '@/lib/utils'
import { type PasswordFormValues, passwordFormSchema } from '../settings-forms'
import { useChangePassword } from '../settings-hooks'

interface SettingsPasswordCardProps {
  hasPassword: boolean
}

export function SettingsPasswordCard({ hasPassword }: SettingsPasswordCardProps) {
  const { t } = useTranslation()
  const changePasswordMutation = useChangePassword()

  const form = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordFormSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  })

  const isPending = form.formState.isSubmitting || changePasswordMutation.isPending

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await changePasswordMutation.mutateAsync({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      })
      toastSuccess('settings.password.updated')
      form.reset()
    } catch (error) {
      toastError(error)
    }
  })

  if (!hasPassword) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t('settings.password.title')}</CardTitle>
          <CardDescription>{t('settings.password.notSetHint')}</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const currentError = form.formState.errors.currentPassword?.message
  const newError = form.formState.errors.newPassword?.message
  const confirmError = form.formState.errors.confirmPassword?.message

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.password.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid max-w-md gap-4" onSubmit={onSubmit} noValidate>
          <div className="grid gap-2">
            <Label htmlFor="settings-current-password">{t('settings.password.currentLabel')}</Label>
            <Input
              id="settings-current-password"
              type="password"
              autoComplete="current-password"
              {...form.register('currentPassword')}
            />
            {currentError ? (
              <p className="text-xs text-destructive" role="alert">
                {translateKey(currentError)}
              </p>
            ) : null}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="settings-new-password">{t('settings.password.newLabel')}</Label>
            <Input
              id="settings-new-password"
              type="password"
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
            {newError ? (
              <p className="text-xs text-destructive" role="alert">
                {translateKey(newError)}
              </p>
            ) : null}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="settings-confirm-password">{t('settings.password.confirmLabel')}</Label>
            <Input
              id="settings-confirm-password"
              type="password"
              autoComplete="new-password"
              {...form.register('confirmPassword')}
            />
            {confirmError ? (
              <p className="text-xs text-destructive" role="alert">
                {translateKey(confirmError)}
              </p>
            ) : null}
          </div>
          <div className="flex justify-start">
            <Button type="submit" disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
              {t('settings.password.submit')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

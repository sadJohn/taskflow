import { useNavigate } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toastError, toastSuccess } from '@/lib/utils'
import { useDeleteAccount } from '../settings-hooks'

interface DeleteAccountDialogProps {
  email: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DeleteAccountDialog({ email, open, onOpenChange }: DeleteAccountDialogProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [confirmInput, setConfirmInput] = useState('')
  const deleteAccountMutation = useDeleteAccount()
  const isPending = deleteAccountMutation.isPending

  useEffect(() => {
    if (open) setConfirmInput('')
  }, [open])

  const matchesEmail = confirmInput.trim().toLowerCase() === email.toLowerCase()

  const handleConfirm = async () => {
    if (!matchesEmail || isPending) return
    try {
      await deleteAccountMutation.mutateAsync({ confirmEmail: confirmInput.trim() })
      toastSuccess('settings.delete.success')
      onOpenChange(false)
      await navigate({ to: '/login', replace: true })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('settings.delete.confirmTitle')}</DialogTitle>
          <DialogDescription>{t('settings.delete.confirmHint')}</DialogDescription>
        </DialogHeader>
        <p className="mt-3 text-sm text-muted-foreground">
          {t('settings.danger.deleteAccountOwnershipHint')}
        </p>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="delete-account-email">{t('settings.delete.emailLabel')}</Label>
          <Input
            id="delete-account-email"
            autoComplete="off"
            placeholder={t('settings.delete.emailPlaceholder')}
            value={confirmInput}
            disabled={isPending}
            onChange={(event) => setConfirmInput(event.target.value)}
          />
        </div>
        <DialogFooter className="mt-6">
          <Button variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
            {t('settings.avatar.cancel')}
          </Button>
          <Button
            variant="destructive"
            disabled={!matchesEmail || isPending}
            onClick={() => void handleConfirm()}
          >
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('settings.delete.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

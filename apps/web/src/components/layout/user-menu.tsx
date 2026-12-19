import { useNavigate } from '@tanstack/react-router'
import { Loader2, LogOut } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSignOut } from '@/features/auth/auth-hooks'
import { toastError, toastSuccess } from '@/lib/utils'

interface UserMenuProps {
  email: string
}

export function UserMenu({ email }: UserMenuProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const signOutMutation = useSignOut()

  const handleSignOut = async () => {
    try {
      await signOutMutation.mutateAsync()
      toastSuccess('auth.signOutSuccess')
      navigate({ to: '/login', replace: true })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <>
      <span className="hidden text-sm text-muted-foreground md:inline">{email}</span>
      <Button
        variant="ghost"
        size="sm"
        disabled={signOutMutation.isPending}
        onClick={() => {
          void handleSignOut()
        }}
      >
        {signOutMutation.isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <LogOut className="size-4" />
        )}
        <span className="hidden sm:inline">{t('auth.signOut')}</span>
      </Button>
    </>
  )
}

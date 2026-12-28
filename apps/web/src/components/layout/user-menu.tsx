import type { UserProfileDto } from '@repo/shared'
import { Link, useNavigate } from '@tanstack/react-router'
import { BookOpen, ChevronDown, Loader2, LogOut, Settings } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { UserAvatar } from '@/components/user-avatar'
import { useSignOut } from '@/features/auth/auth-hooks'
import { toastError, toastSuccess } from '@/lib/utils'

interface UserMenuProps {
  user: Pick<UserProfileDto, 'name' | 'email' | 'imageUrl' | 'isAdmin'>
}

const CLOSE_DELAY_MS = 120

export function UserMenu({ user }: UserMenuProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const signOutMutation = useSignOut()
  const [open, setOpen] = useState(false)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const scheduleClose = () => {
    cancelClose()
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null
      setOpen(false)
    }, CLOSE_DELAY_MS)
  }

  const handleSignOut = async () => {
    try {
      await signOutMutation.mutateAsync()
      setOpen(false)
      toastSuccess('auth.signOutSuccess')
      navigate({ to: '/login', replace: true })
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-2 py-0 pl-1.5 pr-2"
          onMouseEnter={() => setOpen(true)}
          onMouseLeave={scheduleClose}
        >
          <UserAvatar name={user.name} imageUrl={user.imageUrl} size="md" />
          <span className="hidden max-w-24 truncate text-sm sm:inline">{user.name}</span>
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        onMouseEnter={cancelClose}
        onMouseLeave={scheduleClose}
      >
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate font-medium">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {user.isAdmin ? (
          <DropdownMenuItem asChild>
            <Link to="/admin/knowledge">
              <BookOpen className="size-4" />
              {t('userMenu.knowledge')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild>
          <Link to="/settings">
            <Settings className="size-4" />
            {t('userMenu.settings')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={signOutMutation.isPending}
          onSelect={(event) => {
            event.preventDefault()
            void handleSignOut()
          }}
        >
          {signOutMutation.isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
          {t('auth.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

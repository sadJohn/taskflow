import { Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { UserAvatar } from '@/components/user-avatar'

export interface UserSelectOption {
  id: string
  name: string
  imageUrl?: string | null
}

interface UserSelectProps {
  id?: string
  value: string
  onChange: (value: string) => void
  users: UserSelectOption[]
  unassignedLabel: string
  disabled?: boolean
  ariaLabel?: string
}

export function UserSelect({
  id,
  value,
  onChange,
  users,
  unassignedLabel,
  disabled,
  ariaLabel,
}: UserSelectProps) {
  const selectedUser = users.find((user) => user.id === value)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className="w-full justify-between font-normal"
          disabled={disabled}
          aria-label={ariaLabel}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selectedUser ? (
              <>
                <UserAvatar name={selectedUser.name} imageUrl={selectedUser.imageUrl} size="xs" />
                <span className="truncate">{selectedUser.name}</span>
              </>
            ) : (
              <span className="truncate text-muted-foreground">{unassignedLabel}</span>
            )}
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuItem
          onSelect={() => {
            onChange('')
          }}
        >
          <span className="flex-1 truncate">{unassignedLabel}</span>
          {value === '' ? <Check className="size-4" /> : null}
        </DropdownMenuItem>
        {users.map((user) => (
          <DropdownMenuItem
            key={user.id}
            onSelect={() => {
              onChange(user.id)
            }}
          >
            <UserAvatar name={user.name} imageUrl={user.imageUrl} size="xs" />
            <span className="flex-1 truncate">{user.name}</span>
            {value === user.id ? <Check className="size-4" /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

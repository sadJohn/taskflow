import { useState } from 'react'
import { cn, getAvatarInitials } from '@/lib/utils'

type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg'

interface UserAvatarProps {
  name: string
  imageUrl?: string | null
  size?: UserAvatarSize
  className?: string
  online?: boolean
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'size-5 text-[10px]',
  sm: 'size-7 text-xs',
  md: 'size-8 text-sm',
  lg: 'size-16 text-xl',
}

export function UserAvatar({
  name,
  imageUrl = null,
  size = 'md',
  className,
  online = false,
}: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const showImage = Boolean(imageUrl) && failedUrl !== imageUrl

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 select-none rounded-full',
        SIZE_CLASSES[size],
        className,
      )}
    >
      <span className="inline-flex size-full select-none items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground">
        {showImage && imageUrl ? (
          <img
            src={imageUrl}
            alt={name}
            className="size-full object-cover"
            onError={() => setFailedUrl(imageUrl)}
          />
        ) : (
          getAvatarInitials(name)
        )}
      </span>
      {online && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 animate-ring-pulse rounded-full ring-2 ring-emerald-500 ring-offset-2 ring-offset-background"
        />
      )}
    </span>
  )
}

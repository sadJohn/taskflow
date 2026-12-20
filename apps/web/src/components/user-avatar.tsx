import { useState } from 'react'
import { cn, getAvatarInitials } from '@/lib/utils'

type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg'

interface UserAvatarProps {
  name: string
  imageUrl?: string | null
  size?: UserAvatarSize
  className?: string
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'size-5 text-[10px]',
  sm: 'size-7 text-xs',
  md: 'size-8 text-sm',
  lg: 'size-16 text-xl',
}

export function UserAvatar({ name, imageUrl = null, size = 'md', className }: UserAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const showImage = Boolean(imageUrl) && failedUrl !== imageUrl

  return (
    <span
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground',
        SIZE_CLASSES[size],
        className,
      )}
    >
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
  )
}

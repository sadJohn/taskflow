import {
  AVATAR_MAX_BYTES,
  AVATAR_OBJECT_KEY_PREFIX,
  type AvatarContentType,
  avatarContentTypeSchema,
  ErrorCode,
} from '@repo/shared'

const AVATAR_EXTENSIONS: Record<AvatarContentType, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
}

const AVATAR_FILE_NAME_PATTERN = /^[A-Za-z0-9-]+\.(webp|jpg|png)$/

export type AvatarMetadataValidation =
  | { ok: true; contentType: AvatarContentType }
  | {
      ok: false
      code:
        | typeof ErrorCode.InvalidAvatarType
        | typeof ErrorCode.AvatarNotFound
        | typeof ErrorCode.AvatarTooLarge
    }

export function avatarExtension(contentType: AvatarContentType): string {
  return AVATAR_EXTENSIONS[contentType]
}

export function buildAvatarObjectKey(
  userId: string,
  id: string,
  contentType: AvatarContentType,
): string {
  return `${AVATAR_OBJECT_KEY_PREFIX}/${userId}/${id}.${avatarExtension(contentType)}`
}

export function isOwnedAvatarKey(userId: string, objectKey: string): boolean {
  const segments = objectKey.split('/')
  if (segments.length !== 3) return false
  const [prefix, ownerId, fileName] = segments
  return (
    prefix === AVATAR_OBJECT_KEY_PREFIX &&
    ownerId === userId &&
    AVATAR_FILE_NAME_PATTERN.test(fileName ?? '')
  )
}

export function toPublicImageUrl(
  objectKey: string | null,
  publicUrl: string | undefined,
): string | null {
  if (!objectKey || !publicUrl) return null
  return `${publicUrl.replace(/\/+$/, '')}/${objectKey.replace(/^\/+/, '')}`
}

export function validateAvatarMetadata(metadata: {
  contentLength: number | undefined
  contentType: string | undefined
}): AvatarMetadataValidation {
  const contentType = avatarContentTypeSchema.safeParse(metadata.contentType)
  if (!contentType.success) {
    return { ok: false, code: ErrorCode.InvalidAvatarType }
  }
  if (metadata.contentLength === undefined || metadata.contentLength <= 0) {
    return { ok: false, code: ErrorCode.AvatarNotFound }
  }
  if (metadata.contentLength > AVATAR_MAX_BYTES) {
    return { ok: false, code: ErrorCode.AvatarTooLarge }
  }
  return { ok: true, contentType: contentType.data }
}

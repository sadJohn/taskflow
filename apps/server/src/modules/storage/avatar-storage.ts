import {
  AVATAR_MAX_BYTES,
  AVATAR_OBJECT_KEY_PREFIX,
  avatarContentTypeSchema,
  ErrorCode,
} from '@repo/shared'
import { createImageStorage } from './image-storage.js'

const avatarStorage = createImageStorage({
  prefix: AVATAR_OBJECT_KEY_PREFIX,
  extensions: { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' },
  fileNamePattern: /^[A-Za-z0-9-]+\.(webp|jpg|png)$/,
  contentTypeSchema: avatarContentTypeSchema,
  maxBytes: AVATAR_MAX_BYTES,
  errorCodes: {
    invalidType: ErrorCode.InvalidAvatarType,
    notFound: ErrorCode.AvatarNotFound,
    tooLarge: ErrorCode.AvatarTooLarge,
  },
})

export type AvatarMetadataValidation = ReturnType<typeof avatarStorage.validateMetadata>

export const avatarExtension = avatarStorage.extension

export const buildAvatarObjectKey = avatarStorage.buildObjectKey

export const isOwnedAvatarKey = avatarStorage.isOwnedKey

export const validateAvatarMetadata = avatarStorage.validateMetadata

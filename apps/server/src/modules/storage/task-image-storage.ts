import {
  ErrorCode,
  TASK_IMAGE_MAX_BYTES,
  TASK_IMAGE_OBJECT_KEY_PREFIX,
  taskImageContentTypeSchema,
} from '@repo/shared'
import { createImageStorage } from './image-storage.js'

const taskImageStorage = createImageStorage({
  prefix: TASK_IMAGE_OBJECT_KEY_PREFIX,
  extensions: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' },
  fileNamePattern: /^[A-Za-z0-9-]+\.(png|jpg|webp)$/,
  contentTypeSchema: taskImageContentTypeSchema,
  maxBytes: TASK_IMAGE_MAX_BYTES,
  errorCodes: {
    invalidType: ErrorCode.InvalidTaskImageType,
    notFound: ErrorCode.TaskImageNotFound,
    tooLarge: ErrorCode.TaskImageTooLarge,
  },
})

export type TaskImageMetadataValidation = ReturnType<typeof taskImageStorage.validateMetadata>

export const taskImageExtension = taskImageStorage.extension

export const buildTaskImageObjectKey = taskImageStorage.buildObjectKey

export const isOwnedTaskImageKey = taskImageStorage.isOwnedKey

export const validateTaskImageMetadata = taskImageStorage.validateMetadata

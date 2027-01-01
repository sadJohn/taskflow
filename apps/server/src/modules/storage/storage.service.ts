import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { Injectable, Logger } from '@nestjs/common'
import {
  AVATAR_UPLOAD_URL_TTL_SECONDS,
  type AvatarContentType,
  type AvatarUploadUrlDto,
  type ConfirmedTaskImageDto,
  ErrorCode,
  MessageKey,
  TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS,
  TASK_ATTACHMENT_OBJECT_KEY_PREFIX,
  TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS,
  TASK_IMAGE_OBJECT_KEY_PREFIX,
  TASK_IMAGE_UPLOAD_URL_TTL_SECONDS,
  type TaskAttachmentContentType,
  type TaskAttachmentDownloadUrlDto,
  type TaskAttachmentUploadUrlDto,
  type TaskImageContentType,
  type TaskImageUploadUrlDto,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ConfigService } from '../../config/config.service.js'
import { buildAvatarObjectKey, isOwnedAvatarKey, validateAvatarMetadata } from './avatar-storage.js'
import { isExternalImageUrl, toPublicImageUrl } from './image-storage.js'
import {
  buildTaskAttachmentContentDisposition,
  buildTaskAttachmentObjectKey,
  isOwnedTaskAttachmentKey,
  validateTaskAttachmentMetadata,
} from './task-attachment-storage.js'
import {
  buildTaskImageObjectKey,
  isOwnedTaskImageKey,
  validateTaskImageMetadata,
} from './task-image-storage.js'

const AVATAR_ERROR_MESSAGE_KEYS = {
  [ErrorCode.InvalidAvatarType]: MessageKey.InvalidAvatarType,
  [ErrorCode.AvatarNotFound]: MessageKey.AvatarNotFound,
  [ErrorCode.AvatarTooLarge]: MessageKey.AvatarTooLarge,
} as const

const TASK_IMAGE_ERROR_MESSAGE_KEYS = {
  [ErrorCode.InvalidTaskImageType]: MessageKey.InvalidTaskImageType,
  [ErrorCode.TaskImageNotFound]: MessageKey.TaskImageNotFound,
  [ErrorCode.TaskImageTooLarge]: MessageKey.TaskImageTooLarge,
} as const

export interface TaskImageObject {
  key: string
  lastModified: Date
}

export interface TaskAttachmentObject {
  key: string
  lastModified: Date
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return candidate.name === 'NotFound' || candidate.$metadata?.httpStatusCode === 404
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name)
  private readonly client: S3Client | null
  private readonly bucket: string | undefined
  private readonly privateBucket: string | undefined
  private readonly publicUrl: string | undefined

  constructor(config: ConfigService) {
    const endpoint = config.get('S3_ENDPOINT')
    const bucket = config.get('S3_BUCKET')
    const privateBucket = config.get('S3_PRIVATE_BUCKET')
    const accessKeyId = config.get('S3_ACCESS_KEY_ID')
    const secretAccessKey = config.get('S3_SECRET_ACCESS_KEY')
    const publicUrl = config.get('S3_PUBLIC_URL')
    this.bucket = bucket
    this.privateBucket = privateBucket
    this.publicUrl = publicUrl

    if (endpoint && bucket && accessKeyId && secretAccessKey && publicUrl) {
      this.client = new S3Client({
        endpoint,
        region: config.get('S3_REGION'),
        forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
        credentials: { accessKeyId, secretAccessKey },
      })
    } else {
      this.client = null
    }
  }

  isEnabled(): boolean {
    return this.client !== null
  }

  isAttachmentsEnabled(): boolean {
    return this.client !== null && this.privateBucket !== undefined
  }

  toPublicUrl(objectKey: string | null): string | null {
    return toPublicImageUrl(objectKey, this.publicUrl)
  }

  async createAvatarUploadUrl(
    userId: string,
    contentType: AvatarContentType,
  ): Promise<AvatarUploadUrlDto> {
    return this.createImageUploadUrl({
      objectKey: buildAvatarObjectKey(userId, uuidv7(), contentType),
      contentType,
      expiresIn: AVATAR_UPLOAD_URL_TTL_SECONDS,
    })
  }

  async verifyAvatarObject(userId: string, objectKey: string): Promise<void> {
    const head = await this.headOwnedImageObject({
      userId,
      objectKey,
      isOwnedKey: isOwnedAvatarKey,
      invalidKeyCode: ErrorCode.InvalidAvatarKey,
      notFoundCode: ErrorCode.AvatarNotFound,
    })
    const validation = validateAvatarMetadata({
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    })
    if (!validation.ok) {
      throw new BusinessException(validation.code, AVATAR_ERROR_MESSAGE_KEYS[validation.code])
    }
  }

  async createTaskImageUploadUrl(
    userId: string,
    contentType: TaskImageContentType,
  ): Promise<TaskImageUploadUrlDto> {
    return this.createImageUploadUrl({
      objectKey: buildTaskImageObjectKey(userId, uuidv7(), contentType),
      contentType,
      expiresIn: TASK_IMAGE_UPLOAD_URL_TTL_SECONDS,
    })
  }

  async confirmTaskImageUpload(userId: string, objectKey: string): Promise<ConfirmedTaskImageDto> {
    const head = await this.headOwnedImageObject({
      userId,
      objectKey,
      isOwnedKey: isOwnedTaskImageKey,
      invalidKeyCode: ErrorCode.InvalidTaskImageKey,
      notFoundCode: ErrorCode.TaskImageNotFound,
    })
    const validation = validateTaskImageMetadata({
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    })
    if (!validation.ok) {
      throw new BusinessException(validation.code, TASK_IMAGE_ERROR_MESSAGE_KEYS[validation.code])
    }

    const url = this.toPublicUrl(objectKey)
    if (!url) {
      throw new BusinessException(ErrorCode.StorageUnavailable)
    }
    return { url }
  }

  async listTaskImages(): Promise<TaskImageObject[]> {
    const { client, bucket } = this.requireClient()
    const objects: TaskImageObject[] = []
    let continuationToken: string | undefined
    do {
      const response = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: `${TASK_IMAGE_OBJECT_KEY_PREFIX}/`,
          ContinuationToken: continuationToken,
        }),
      )
      for (const item of response.Contents ?? []) {
        if (!item.Key) continue
        objects.push({
          key: item.Key,
          lastModified: item.LastModified ?? new Date(0),
        })
      }
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined
    } while (continuationToken)
    return objects
  }

  async deleteTaskImageObject(objectKey: string): Promise<boolean> {
    if (!this.client || !this.bucket) return false
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }))
      return true
    } catch (error) {
      this.logger.warn(
        { objectKey, err: error instanceof Error ? error : new Error(String(error)) },
        '删除任务图片对象失败',
      )
      return false
    }
  }

  async tryDeleteObject(objectKey: string | null): Promise<void> {
    // OAuth 头像的 image 字段是外部 URL，不属于对象存储，跳过删除
    if (!objectKey || !this.client || !this.bucket || isExternalImageUrl(objectKey)) return
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }))
    } catch (error) {
      this.logger.warn(
        { objectKey, err: error instanceof Error ? error : new Error(String(error)) },
        '删除对象失败',
      )
    }
  }

  async createTaskAttachmentUploadUrl(
    taskId: string,
    uploaderId: string,
    contentType: TaskAttachmentContentType,
  ): Promise<TaskAttachmentUploadUrlDto> {
    const { client, bucket } = this.requirePrivateClient()
    const objectKey = buildTaskAttachmentObjectKey(taskId, uploaderId, uuidv7(), contentType)
    const expiresIn = TASK_ATTACHMENT_UPLOAD_URL_TTL_SECONDS
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: contentType,
    })
    const uploadUrl = await getSignedUrl(client, command, { expiresIn })
    return { uploadUrl, objectKey, expiresIn }
  }

  async verifyTaskAttachmentObject(
    taskId: string,
    uploaderId: string,
    objectKey: string,
  ): Promise<{ contentType: TaskAttachmentContentType; sizeBytes: number }> {
    if (!isOwnedTaskAttachmentKey(taskId, uploaderId, objectKey)) {
      throw new BusinessException(ErrorCode.InvalidTaskAttachmentKey)
    }
    const { client, bucket } = this.requirePrivateClient()
    let head: { ContentType?: string; ContentLength?: number }
    try {
      head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }))
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new BusinessException(ErrorCode.TaskAttachmentNotFound)
      }
      throw error
    }
    const validation = validateTaskAttachmentMetadata(objectKey, {
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    })
    if (!validation.ok) {
      throw new BusinessException(validation.code)
    }
    return { contentType: validation.contentType, sizeBytes: validation.sizeBytes }
  }

  async createTaskAttachmentDownloadUrl(
    objectKey: string,
    originalName: string,
  ): Promise<TaskAttachmentDownloadUrlDto> {
    const { client, bucket } = this.requirePrivateClient()
    const expiresIn = TASK_ATTACHMENT_DOWNLOAD_URL_TTL_SECONDS
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ResponseContentDisposition: buildTaskAttachmentContentDisposition(originalName),
    })
    const url = await getSignedUrl(client, command, { expiresIn })
    return { url, expiresIn }
  }

  async listTaskAttachmentObjects(): Promise<TaskAttachmentObject[]> {
    const { client, bucket } = this.requirePrivateClient()
    const objects: TaskAttachmentObject[] = []
    let continuationToken: string | undefined
    do {
      const response = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: `${TASK_ATTACHMENT_OBJECT_KEY_PREFIX}/`,
          ContinuationToken: continuationToken,
        }),
      )
      for (const item of response.Contents ?? []) {
        if (!item.Key) continue
        objects.push({
          key: item.Key,
          lastModified: item.LastModified ?? new Date(0),
        })
      }
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined
    } while (continuationToken)
    return objects
  }

  async deleteTaskAttachmentObject(objectKey: string): Promise<boolean> {
    if (!this.client || !this.privateBucket) return false
    try {
      await this.client.send(
        new DeleteObjectCommand({ Bucket: this.privateBucket, Key: objectKey }),
      )
      return true
    } catch (error) {
      this.logger.warn(
        { objectKey, err: error instanceof Error ? error : new Error(String(error)) },
        '删除任务附件对象失败',
      )
      return false
    }
  }

  private async createImageUploadUrl(input: {
    objectKey: string
    contentType: string
    expiresIn: number
  }): Promise<{ uploadUrl: string; objectKey: string; expiresIn: number }> {
    const { client, bucket } = this.requireClient()
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: input.objectKey,
      ContentType: input.contentType,
    })
    const uploadUrl = await getSignedUrl(client, command, { expiresIn: input.expiresIn })
    return { uploadUrl, objectKey: input.objectKey, expiresIn: input.expiresIn }
  }

  /**
   * 校验对象 key 归属当前用户后读取对象元数据，对象不存在时按传入错误码抛出。
   * 供头像与任务图片确认上传流程复用。
   */
  private async headOwnedImageObject(input: {
    userId: string
    objectKey: string
    isOwnedKey: (userId: string, objectKey: string) => boolean
    invalidKeyCode: ErrorCode
    notFoundCode: ErrorCode
  }): Promise<{ ContentType?: string; ContentLength?: number }> {
    if (!input.isOwnedKey(input.userId, input.objectKey)) {
      throw new BusinessException(input.invalidKeyCode)
    }
    const { client, bucket } = this.requireClient()
    try {
      return await client.send(new HeadObjectCommand({ Bucket: bucket, Key: input.objectKey }))
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new BusinessException(input.notFoundCode)
      }
      throw error
    }
  }

  private requireClient(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      throw new BusinessException(ErrorCode.StorageUnavailable)
    }
    return { client: this.client, bucket: this.bucket }
  }

  private requirePrivateClient(): { client: S3Client; bucket: string } {
    if (!this.client || !this.privateBucket) {
      throw new BusinessException(ErrorCode.StorageUnavailable)
    }
    return { client: this.client, bucket: this.privateBucket }
  }
}

import {
  DeleteObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { HttpStatus, Injectable, Logger } from '@nestjs/common'
import {
  AVATAR_UPLOAD_URL_TTL_SECONDS,
  type AvatarContentType,
  type AvatarUploadUrlDto,
  ErrorCode,
  MessageKey,
} from '@repo/shared'
import { uuidv7 } from 'uuidv7'
import { BusinessException } from '../../common/exceptions/business.exception.js'
import { ConfigService } from '../../config/config.service.js'
import {
  buildAvatarObjectKey,
  isExternalImageUrl,
  isOwnedAvatarKey,
  toPublicImageUrl,
  validateAvatarMetadata,
} from './avatar-storage.js'

const AVATAR_ERROR_MESSAGE_KEYS = {
  [ErrorCode.InvalidAvatarType]: MessageKey.InvalidAvatarType,
  [ErrorCode.AvatarNotFound]: MessageKey.AvatarNotFound,
  [ErrorCode.AvatarTooLarge]: MessageKey.AvatarTooLarge,
} as const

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
  private readonly publicUrl: string | undefined

  constructor(config: ConfigService) {
    const endpoint = config.get('S3_ENDPOINT')
    const bucket = config.get('S3_BUCKET')
    const accessKeyId = config.get('S3_ACCESS_KEY_ID')
    const secretAccessKey = config.get('S3_SECRET_ACCESS_KEY')
    const publicUrl = config.get('S3_PUBLIC_URL')
    this.bucket = bucket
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

  toPublicUrl(objectKey: string | null): string | null {
    return toPublicImageUrl(objectKey, this.publicUrl)
  }

  async createAvatarUploadUrl(
    userId: string,
    contentType: AvatarContentType,
  ): Promise<AvatarUploadUrlDto> {
    const { client, bucket } = this.requireClient()
    const objectKey = buildAvatarObjectKey(userId, uuidv7(), contentType)
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: contentType,
    })
    const uploadUrl = await getSignedUrl(client, command, {
      expiresIn: AVATAR_UPLOAD_URL_TTL_SECONDS,
    })
    return { uploadUrl, objectKey, expiresIn: AVATAR_UPLOAD_URL_TTL_SECONDS }
  }

  async verifyAvatarObject(userId: string, objectKey: string): Promise<void> {
    if (!isOwnedAvatarKey(userId, objectKey)) {
      throw new BusinessException(ErrorCode.InvalidAvatarKey, MessageKey.InvalidAvatarKey)
    }
    const { client, bucket } = this.requireClient()

    let head: { ContentType?: string; ContentLength?: number }
    try {
      head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }))
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new BusinessException(
          ErrorCode.AvatarNotFound,
          MessageKey.AvatarNotFound,
          undefined,
          HttpStatus.NOT_FOUND,
        )
      }
      throw error
    }

    const validation = validateAvatarMetadata({
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    })
    if (!validation.ok) {
      const httpStatus =
        validation.code === ErrorCode.AvatarNotFound ? HttpStatus.NOT_FOUND : HttpStatus.BAD_REQUEST
      throw new BusinessException(
        validation.code,
        AVATAR_ERROR_MESSAGE_KEYS[validation.code],
        undefined,
        httpStatus,
      )
    }
  }

  async tryDeleteObject(objectKey: string | null): Promise<void> {
    // OAuth 头像的 image 字段是外部 URL，不属于对象存储，跳过删除
    if (!objectKey || !this.client || !this.bucket || isExternalImageUrl(objectKey)) return
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: objectKey }))
    } catch (error) {
      this.logger.warn(
        `删除对象失败 ${objectKey}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  private requireClient(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      throw new BusinessException(
        ErrorCode.StorageUnavailable,
        MessageKey.StorageUnavailable,
        undefined,
        HttpStatus.SERVICE_UNAVAILABLE,
      )
    }
    return { client: this.client, bucket: this.bucket }
  }
}

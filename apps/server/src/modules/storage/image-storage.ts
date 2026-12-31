export type ImageMetadataValidation<TContentType extends string, TErrorCode extends string> =
  { ok: true; contentType: TContentType } | { ok: false; code: TErrorCode }

export interface ImageStorageConfig<
  TContentType extends string,
  TInvalidCode extends string,
  TNotFoundCode extends string,
  TTooLargeCode extends string,
> {
  prefix: string
  extensions: Record<TContentType, string>
  fileNamePattern: RegExp
  contentTypeSchema: {
    safeParse(input: unknown): { success: true; data: TContentType } | { success: false }
  }
  maxBytes: number
  errorCodes: {
    invalidType: TInvalidCode
    notFound: TNotFoundCode
    tooLarge: TTooLargeCode
  }
}

export interface ImageStorage<TContentType extends string, TErrorCode extends string> {
  extension(contentType: TContentType): string
  buildObjectKey(userId: string, id: string, contentType: TContentType): string
  isOwnedKey(userId: string, objectKey: string): boolean
  validateMetadata(metadata: {
    contentLength: number | undefined
    contentType: string | undefined
  }): ImageMetadataValidation<TContentType, TErrorCode>
}

/**
 * 生成按用户目录隔离的图片对象存储工具：key 规则、归属校验与元数据校验。
 * 头像与任务图片共用同一套逻辑，仅前缀、类型、大小上限与错误码不同。
 */
export function createImageStorage<
  TContentType extends string,
  TInvalidCode extends string,
  TNotFoundCode extends string,
  TTooLargeCode extends string,
>(
  config: ImageStorageConfig<TContentType, TInvalidCode, TNotFoundCode, TTooLargeCode>,
): ImageStorage<TContentType, TInvalidCode | TNotFoundCode | TTooLargeCode> {
  return {
    extension(contentType) {
      return config.extensions[contentType]
    },
    buildObjectKey(userId, id, contentType) {
      return `${config.prefix}/${userId}/${id}.${config.extensions[contentType]}`
    },
    isOwnedKey(userId, objectKey) {
      const segments = objectKey.split('/')
      if (segments.length !== 3) return false
      const [prefix, ownerId, fileName] = segments
      return (
        prefix === config.prefix &&
        ownerId === userId &&
        config.fileNamePattern.test(fileName ?? '')
      )
    },
    validateMetadata(metadata) {
      const contentType = config.contentTypeSchema.safeParse(metadata.contentType)
      if (!contentType.success) {
        return { ok: false, code: config.errorCodes.invalidType }
      }
      if (metadata.contentLength === undefined || metadata.contentLength <= 0) {
        return { ok: false, code: config.errorCodes.notFound }
      }
      if (metadata.contentLength > config.maxBytes) {
        return { ok: false, code: config.errorCodes.tooLarge }
      }
      return { ok: true, contentType: contentType.data }
    },
  }
}

const EXTERNAL_IMAGE_URL_PATTERN = /^https?:\/\//i

export function isExternalImageUrl(value: string): boolean {
  return EXTERNAL_IMAGE_URL_PATTERN.test(value)
}

/**
 * 兼容两类图片值：外部绝对地址直接返回；
 * 本地上传的对象 key 拼接公共访问地址。
 */
export function toPublicImageUrl(
  objectKey: string | null,
  publicUrl: string | undefined,
): string | null {
  if (!objectKey) return null
  if (isExternalImageUrl(objectKey)) return objectKey
  if (!publicUrl) return null
  return `${publicUrl.replace(/\/+$/, '')}/${objectKey.replace(/^\/+/, '')}`
}

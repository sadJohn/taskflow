import {
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'
import { StorageService } from '../../../src/modules/storage/storage.service.js'

const { getSignedUrlMock } = vi.hoisted(() => ({
  getSignedUrlMock: vi.fn(),
}))

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: getSignedUrlMock,
}))

const fullConfig = {
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_BUCKET: 'taskflow-media',
  S3_ACCESS_KEY_ID: 'minioadmin',
  S3_SECRET_ACCESS_KEY: 'minioadmin',
  S3_FORCE_PATH_STYLE: true,
  S3_PUBLIC_URL: 'http://localhost:9000/taskflow-media',
}

function createService(config: Record<string, unknown> = fullConfig): StorageService {
  return new StorageService({
    get: (key: string) => config[key],
  } as unknown as ConfigService)
}

describe('StorageService', () => {
  const sendSpy = vi.spyOn(S3Client.prototype, 'send')

  beforeEach(() => {
    getSignedUrlMock.mockReset()
    sendSpy.mockReset()
    sendSpy.mockResolvedValue({} as never)
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('存储未配置时抛出 StorageUnavailable', async () => {
    const service = createService({})
    await expect(service.createAvatarUploadUrl('u1', 'image/webp')).rejects.toMatchObject({
      code: 'STORAGE_UNAVAILABLE',
      messageKey: 'storage.error.unavailable',
    })
  })

  it('生成预签名上传地址并返回 300 秒有效期', async () => {
    const service = createService()
    getSignedUrlMock.mockResolvedValueOnce('https://upload.test/signed')
    await expect(service.createAvatarUploadUrl('u1', 'image/webp')).resolves.toMatchObject({
      uploadUrl: 'https://upload.test/signed',
      expiresIn: 300,
      objectKey: expect.stringMatching(/^avatars\/u1\/.+\.webp$/),
    })
    const [, command, options] = getSignedUrlMock.mock.calls[0] as [
      S3Client,
      PutObjectCommand,
      { expiresIn: number },
    ]
    expect(command).toBeInstanceOf(PutObjectCommand)
    expect(command.input).toMatchObject({
      Bucket: 'taskflow-media',
      ContentType: 'image/webp',
    })
    expect(options).toEqual({ expiresIn: 300 })
  })

  it('verifyAvatarObject 拒绝非本人 key，且不发起 HeadObject', async () => {
    const service = createService()
    await expect(service.verifyAvatarObject('u1', 'avatars/u2/a.webp')).rejects.toMatchObject({
      code: 'INVALID_AVATAR_KEY',
    })
    expect(sendSpy).not.toHaveBeenCalled()
  })

  it('verifyAvatarObject 在 HeadObject 404 时抛出 AVATAR_NOT_FOUND', async () => {
    const service = createService()
    sendSpy.mockRejectedValueOnce(
      Object.assign(new Error('NotFound'), {
        name: 'NotFound',
        $metadata: { httpStatusCode: 404 },
      }),
    )
    await expect(service.verifyAvatarObject('u1', 'avatars/u1/a.webp')).rejects.toMatchObject({
      code: 'AVATAR_NOT_FOUND',
      messageKey: 'storage.error.avatar_not_found',
    })
  })

  it('verifyAvatarObject 对不合法的元数据抛出对应错误码', async () => {
    const service = createService()
    sendSpy.mockResolvedValueOnce({ ContentType: 'text/html', ContentLength: 1024 } as never)
    await expect(service.verifyAvatarObject('u1', 'avatars/u1/a.webp')).rejects.toMatchObject({
      code: 'INVALID_AVATAR_TYPE',
      messageKey: 'storage.error.invalid_avatar_type',
    })

    sendSpy.mockResolvedValueOnce({
      ContentType: 'image/webp',
      ContentLength: 512 * 1024 + 1,
    } as never)
    await expect(service.verifyAvatarObject('u1', 'avatars/u1/a.webp')).rejects.toMatchObject({
      code: 'AVATAR_TOO_LARGE',
      messageKey: 'storage.error.avatar_too_large',
    })

    sendSpy.mockResolvedValueOnce({ ContentType: 'image/webp', ContentLength: 0 } as never)
    await expect(service.verifyAvatarObject('u1', 'avatars/u1/a.webp')).rejects.toMatchObject({
      code: 'AVATAR_NOT_FOUND',
    })
  })

  it('verifyAvatarObject 对合法对象不抛出异常，并发送 HeadObject 命令', async () => {
    const service = createService()
    sendSpy.mockResolvedValueOnce({ ContentType: 'image/webp', ContentLength: 1024 } as never)
    await expect(service.verifyAvatarObject('u1', 'avatars/u1/a.webp')).resolves.toBeUndefined()
    expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand)
  })

  it('tryDeleteObject 在 S3 报错时只 warn 不抛出', async () => {
    const service = createService()
    sendSpy.mockRejectedValueOnce(new Error('s3 down'))
    await expect(service.tryDeleteObject('avatars/u1/a.webp')).resolves.toBeUndefined()
  })

  it('tryDeleteObject 跳过外部头像 URL，不发送 S3 请求', async () => {
    const service = createService()
    await expect(
      service.tryDeleteObject('https://avatars.githubusercontent.com/u/1?v=4'),
    ).resolves.toBeUndefined()
    expect(sendSpy).not.toHaveBeenCalled()
  })

  it('toPublicUrl 按公共访问地址拼接并处理空值', () => {
    const service = createService()
    expect(service.toPublicUrl('avatars/u1/a.webp')).toBe(
      'http://localhost:9000/taskflow-media/avatars/u1/a.webp',
    )
    expect(service.toPublicUrl('https://avatars.githubusercontent.com/u/1?v=4')).toBe(
      'https://avatars.githubusercontent.com/u/1?v=4',
    )
    expect(service.toPublicUrl(null)).toBeNull()
  })

  it('createTaskImageUploadUrl 生成预签名上传地址与 task-images key', async () => {
    const service = createService()
    getSignedUrlMock.mockResolvedValueOnce('https://upload.test/task-image')
    await expect(service.createTaskImageUploadUrl('u1', 'image/png')).resolves.toMatchObject({
      uploadUrl: 'https://upload.test/task-image',
      expiresIn: 300,
      objectKey: expect.stringMatching(/^task-images\/u1\/.+\.png$/),
    })
    const [, command, options] = getSignedUrlMock.mock.calls[0] as [
      S3Client,
      PutObjectCommand,
      { expiresIn: number },
    ]
    expect(command).toBeInstanceOf(PutObjectCommand)
    expect(command.input).toMatchObject({
      Bucket: 'taskflow-media',
      ContentType: 'image/png',
    })
    expect(options).toEqual({ expiresIn: 300 })
  })

  it('confirmTaskImageUpload 拒绝非本人 key，且不发起 HeadObject', async () => {
    const service = createService()
    await expect(
      service.confirmTaskImageUpload('u1', 'task-images/u2/a.png'),
    ).rejects.toMatchObject({ code: 'INVALID_TASK_IMAGE_KEY' })
    expect(sendSpy).not.toHaveBeenCalled()
  })

  it('confirmTaskImageUpload 校验对象并返回公开 URL', async () => {
    const service = createService()
    sendSpy.mockResolvedValueOnce({ ContentType: 'image/png', ContentLength: 1024 } as never)
    await expect(service.confirmTaskImageUpload('u1', 'task-images/u1/a.png')).resolves.toEqual({
      url: 'http://localhost:9000/taskflow-media/task-images/u1/a.png',
    })
    expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand)

    sendSpy.mockRejectedValueOnce(
      Object.assign(new Error('NotFound'), {
        name: 'NotFound',
        $metadata: { httpStatusCode: 404 },
      }),
    )
    await expect(
      service.confirmTaskImageUpload('u1', 'task-images/u1/a.png'),
    ).rejects.toMatchObject({ code: 'TASK_IMAGE_NOT_FOUND' })

    sendSpy.mockResolvedValueOnce({ ContentType: 'image/gif', ContentLength: 1024 } as never)
    await expect(
      service.confirmTaskImageUpload('u1', 'task-images/u1/a.png'),
    ).rejects.toMatchObject({ code: 'INVALID_TASK_IMAGE_TYPE' })
  })

  it('listTaskImages 分页列举 task-images 前缀对象', async () => {
    const service = createService()
    const old = new Date('2026-12-01T00:00:00.000Z')
    sendSpy
      .mockResolvedValueOnce({
        Contents: [{ Key: 'task-images/u1/a.png', LastModified: old }],
        IsTruncated: true,
        NextContinuationToken: 'next',
      } as never)
      .mockResolvedValueOnce({
        Contents: [{ Key: 'task-images/u2/b.jpg', LastModified: old }],
        IsTruncated: false,
      } as never)

    await expect(service.listTaskImages()).resolves.toEqual([
      { key: 'task-images/u1/a.png', lastModified: old },
      { key: 'task-images/u2/b.jpg', lastModified: old },
    ])
    const firstCommand = sendSpy.mock.calls[0]?.[0]
    if (!(firstCommand instanceof ListObjectsV2Command)) {
      throw new Error('expected ListObjectsV2Command')
    }
    expect(firstCommand.input).toMatchObject({
      Bucket: 'taskflow-media',
      Prefix: 'task-images/',
    })
    const secondCommand = sendSpy.mock.calls[1]?.[0]
    if (!(secondCommand instanceof ListObjectsV2Command)) {
      throw new Error('expected ListObjectsV2Command')
    }
    expect(secondCommand.input).toMatchObject({
      ContinuationToken: 'next',
    })
  })

  it('deleteTaskImageObject 成功返回 true，S3 报错时 warn 并返回 false', async () => {
    const service = createService()
    await expect(service.deleteTaskImageObject('task-images/u1/a.png')).resolves.toBe(true)
    expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(DeleteObjectCommand)

    sendSpy.mockRejectedValueOnce(new Error('s3 down'))
    await expect(service.deleteTaskImageObject('task-images/u1/a.png')).resolves.toBe(false)
  })
})

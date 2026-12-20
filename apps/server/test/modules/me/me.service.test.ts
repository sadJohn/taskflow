import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeRepository } from '../../../src/modules/me/me.repository.js'
import { MeService } from '../../../src/modules/me/me.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const findProfileByIdMock = vi.fn()
const findByIdMock = vi.fn()
const updateNameMock = vi.fn()
const updateImageMock = vi.fn()
const toPublicUrlMock = vi.fn()
const createUploadUrlMock = vi.fn()
const verifyAvatarObjectMock = vi.fn()
const tryDeleteObjectMock = vi.fn()

function createService(): MeService {
  return new MeService(
    {
      findProfileById: findProfileByIdMock,
      findById: findByIdMock,
      updateName: updateNameMock,
      updateImage: updateImageMock,
    } as unknown as MeRepository,
    {
      toPublicUrl: toPublicUrlMock,
      createAvatarUploadUrl: createUploadUrlMock,
      verifyAvatarObject: verifyAvatarObjectMock,
      tryDeleteObject: tryDeleteObjectMock,
    } as unknown as StorageService,
  )
}

describe('MeService', () => {
  beforeEach(() => {
    findProfileByIdMock.mockReset()
    findByIdMock.mockReset()
    updateNameMock.mockReset()
    updateImageMock.mockReset()
    toPublicUrlMock.mockReset()
    createUploadUrlMock.mockReset()
    verifyAvatarObjectMock.mockReset()
    tryDeleteObjectMock.mockReset()
  })

  it('getProfile 返回完整资料并解析头像 URL', async () => {
    const service = createService()
    findProfileByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: 'avatars/u1/a.webp',
      hasPassword: true,
    })
    toPublicUrlMock.mockReturnValue('http://media.test/avatars/u1/a.webp')
    await expect(service.getProfile('u1')).resolves.toEqual({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      imageUrl: 'http://media.test/avatars/u1/a.webp',
      hasPassword: true,
    })
    expect(toPublicUrlMock).toHaveBeenCalledWith('avatars/u1/a.webp')
  })

  it('用户不存在时抛出 Unauthorized', async () => {
    const service = createService()
    findProfileByIdMock.mockResolvedValue(null)
    await expect(service.getProfile('u1')).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      messageKey: 'common.unauthorized',
    })
  })

  it('updateProfile 更新昵称并返回最新资料', async () => {
    const service = createService()
    updateNameMock.mockResolvedValue(true)
    findProfileByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Bob',
      image: null,
      hasPassword: true,
    })
    toPublicUrlMock.mockReturnValue(null)
    await expect(service.updateProfile('u1', { name: 'Bob' })).resolves.toMatchObject({
      name: 'Bob',
    })
    expect(updateNameMock).toHaveBeenCalledWith('u1', 'Bob')
  })

  it('updateProfile 更新不到用户时抛出 Unauthorized', async () => {
    const service = createService()
    updateNameMock.mockResolvedValue(false)
    await expect(service.updateProfile('u1', { name: 'Bob' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
      messageKey: 'common.unauthorized',
    })
    expect(findProfileByIdMock).not.toHaveBeenCalled()
  })

  it('createAvatarUploadUrl 透传 contentType 给存储服务', async () => {
    const service = createService()
    createUploadUrlMock.mockResolvedValue({
      uploadUrl: 'https://s',
      objectKey: 'avatars/u1/a.webp',
      expiresIn: 300,
    })
    await expect(
      service.createAvatarUploadUrl('u1', { contentType: 'image/webp' }),
    ).resolves.toMatchObject({
      objectKey: 'avatars/u1/a.webp',
    })
    expect(createUploadUrlMock).toHaveBeenCalledWith('u1', 'image/webp')
  })

  it('updateAvatar 校验对象、写入新 key，并清理旧头像', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: 'avatars/u1/old.webp',
    })
    updateImageMock.mockResolvedValue(true)
    verifyAvatarObjectMock.mockResolvedValue(undefined)
    findProfileByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: 'avatars/u1/new.webp',
      hasPassword: true,
    })
    toPublicUrlMock.mockReturnValue('http://media.test/avatars/u1/new.webp')
    await expect(
      service.updateAvatar('u1', { objectKey: 'avatars/u1/new.webp' }),
    ).resolves.toMatchObject({
      imageUrl: 'http://media.test/avatars/u1/new.webp',
    })
    expect(verifyAvatarObjectMock).toHaveBeenCalledWith('u1', 'avatars/u1/new.webp')
    expect(updateImageMock).toHaveBeenCalledWith('u1', 'avatars/u1/new.webp')
    expect(tryDeleteObjectMock).toHaveBeenCalledWith('avatars/u1/old.webp')
  })

  it('新旧 key 相同时不删除当前头像', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: 'avatars/u1/same.webp',
    })
    updateImageMock.mockResolvedValue(true)
    verifyAvatarObjectMock.mockResolvedValue(undefined)
    findProfileByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: 'avatars/u1/same.webp',
      hasPassword: true,
    })
    toPublicUrlMock.mockReturnValue('http://media.test/avatars/u1/same.webp')
    await service.updateAvatar('u1', { objectKey: 'avatars/u1/same.webp' })
    expect(tryDeleteObjectMock).not.toHaveBeenCalled()
  })

  it('verifyAvatarObject 失败时不更新 user.image', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      image: null,
    })
    verifyAvatarObjectMock.mockRejectedValue(new Error('invalid'))
    await expect(service.updateAvatar('u1', { objectKey: 'avatars/u2/x.webp' })).rejects.toThrow(
      'invalid',
    )
    expect(updateImageMock).not.toHaveBeenCalled()
  })

  it('用户不存在时 updateAvatar 抛出 Unauthorized 且不校验对象', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue(null)
    await expect(
      service.updateAvatar('u1', { objectKey: 'avatars/u1/a.webp' }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    expect(verifyAvatarObjectMock).not.toHaveBeenCalled()
  })
})

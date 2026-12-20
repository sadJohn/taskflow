import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MeRepository } from '../../../src/modules/me/me.repository.js'
import { MeService } from '../../../src/modules/me/me.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const findProfileByIdMock = vi.fn()
const updateNameMock = vi.fn()
const toPublicUrlMock = vi.fn()

function createService(): MeService {
  return new MeService(
    {
      findProfileById: findProfileByIdMock,
      updateName: updateNameMock,
    } as unknown as MeRepository,
    { toPublicUrl: toPublicUrlMock } as unknown as StorageService,
  )
}

describe('MeService', () => {
  beforeEach(() => {
    findProfileByIdMock.mockReset()
    updateNameMock.mockReset()
    toPublicUrlMock.mockReset()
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
})

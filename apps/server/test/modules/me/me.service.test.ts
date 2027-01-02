import { ErrorCode, MessageKey } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConfigService } from '../../../src/config/config.service.js'
import type { TaskCacheService } from '../../../src/modules/cache/task-cache.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { MeRepository } from '../../../src/modules/me/me.repository.js'
import { MeService } from '../../../src/modules/me/me.service.js'
import type { StorageService } from '../../../src/modules/storage/storage.service.js'

const findProfileByIdMock = vi.fn()
const findByIdMock = vi.fn()
const updateNameMock = vi.fn()
const updateImageMock = vi.fn()
const listCoMemberIdsMock = vi.fn()
const listUsersByIdsMock = vi.fn()
const deleteByIdMock = vi.fn()
const isOrganizationOwnerMock = vi.fn()
const ownsOrganizationProjectMock = vi.fn()
const lockOwnershipRowsForUserMock = vi.fn()
const deletePersonalTasksMock = vi.fn()
const transactionRunMock = vi.fn()
const toPublicUrlMock = vi.fn()
const createUploadUrlMock = vi.fn()
const verifyAvatarObjectMock = vi.fn()
const tryDeleteObjectMock = vi.fn()
const invalidateUsersMock = vi.fn()

const txStub = { __tx: true }

function createService(): MeService {
  transactionRunMock.mockImplementation(async (fn: (tx: typeof txStub) => Promise<unknown>) =>
    fn(txStub),
  )
  return new MeService(
    {
      findProfileById: findProfileByIdMock,
      findById: findByIdMock,
      updateName: updateNameMock,
      updateImage: updateImageMock,
      listCoMemberIds: listCoMemberIdsMock,
      listUsersByIds: listUsersByIdsMock,
      deleteById: deleteByIdMock,
      isOrganizationOwner: isOrganizationOwnerMock,
      ownsOrganizationProject: ownsOrganizationProjectMock,
      lockOwnershipRowsForUser: lockOwnershipRowsForUserMock,
      deletePersonalTasks: deletePersonalTasksMock,
    } as unknown as MeRepository,
    {
      toPublicUrl: toPublicUrlMock,
      createAvatarUploadUrl: createUploadUrlMock,
      verifyAvatarObject: verifyAvatarObjectMock,
      tryDeleteObject: tryDeleteObjectMock,
    } as unknown as StorageService,
    { invalidateUsers: invalidateUsersMock } as unknown as TaskCacheService,
    { get: () => ['admin@example.com'] } as unknown as ConfigService,
    { run: transactionRunMock } as unknown as DatabaseTransactionService,
  )
}

describe('MeService', () => {
  beforeEach(() => {
    findProfileByIdMock.mockReset()
    findByIdMock.mockReset()
    updateNameMock.mockReset()
    updateImageMock.mockReset()
    listCoMemberIdsMock.mockReset()
    listUsersByIdsMock.mockReset()
    deleteByIdMock.mockReset()
    isOrganizationOwnerMock.mockReset()
    ownsOrganizationProjectMock.mockReset()
    lockOwnershipRowsForUserMock.mockReset()
    deletePersonalTasksMock.mockReset()
    transactionRunMock.mockReset()
    toPublicUrlMock.mockReset()
    createUploadUrlMock.mockReset()
    verifyAvatarObjectMock.mockReset()
    tryDeleteObjectMock.mockReset()
    invalidateUsersMock.mockReset()
    isOrganizationOwnerMock.mockResolvedValue(false)
    ownsOrganizationProjectMock.mockResolvedValue(false)
    lockOwnershipRowsForUserMock.mockResolvedValue(undefined)
    deletePersonalTasksMock.mockResolvedValue(undefined)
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
      isAdmin: false,
    })
    expect(toPublicUrlMock).toHaveBeenCalledWith('avatars/u1/a.webp')
  })

  it('getProfile 对白名单邮箱返回 isAdmin: true', async () => {
    const service = createService()
    findProfileByIdMock.mockResolvedValue({
      id: 'admin-1',
      email: 'Admin@Example.com',
      name: 'Admin',
      image: null,
      hasPassword: true,
    })
    toPublicUrlMock.mockReturnValue(null)
    await expect(service.getProfile('admin-1')).resolves.toMatchObject({ isAdmin: true })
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

  it('确认邮箱不一致时抛 ConfirmationMismatch 且不删除用户', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'A',
      image: null,
    })
    await expect(service.deleteAccount('u1', { confirmEmail: 'x@y.com' })).rejects.toMatchObject({
      code: 'CONFIRMATION_MISMATCH',
    })
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('注销成功：删除用户、清理头像对象并失效同项目成员任务缓存', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'A',
      image: 'avatars/u1/a.webp',
    })
    listCoMemberIdsMock.mockResolvedValue(['u2'])
    deleteByIdMock.mockResolvedValue(true)
    invalidateUsersMock.mockResolvedValue(undefined)
    await expect(service.deleteAccount('u1', { confirmEmail: 'a@b.com' })).resolves.toBeNull()
    expect(tryDeleteObjectMock).toHaveBeenCalledWith('avatars/u1/a.webp')
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2'])
  })

  it('缓存失效失败不影响注销结果', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'A',
      image: null,
    })
    listCoMemberIdsMock.mockResolvedValue(['u2'])
    deleteByIdMock.mockResolvedValue(true)
    invalidateUsersMock.mockRejectedValue(new Error('redis down'))
    await expect(service.deleteAccount('u1', { confirmEmail: 'a@b.com' })).resolves.toBeNull()
  })

  it('用户已不存在时注销抛 Unauthorized 且不删除', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue(null)
    await expect(service.deleteAccount('u1', { confirmEmail: 'a@b.com' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('并发删除导致 deleteById 返回 false 时抛 Unauthorized 且不清理头像与缓存', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'A',
      image: 'avatars/u1/a.webp',
    })
    listCoMemberIdsMock.mockResolvedValue(['u2'])
    deleteByIdMock.mockResolvedValue(false)
    await expect(service.deleteAccount('u1', { confirmEmail: 'a@b.com' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
    expect(tryDeleteObjectMock).not.toHaveBeenCalled()
    expect(invalidateUsersMock).not.toHaveBeenCalled()
  })

  it('组织所有者注销被拒：事务内锁行复核后不删除任何数据', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      name: 'A',
      image: null,
    })
    isOrganizationOwnerMock.mockResolvedValue(true)
    await expect(
      service.deleteAccount('u1', { confirmEmail: 'u1@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
    })
    expect(transactionRunMock).toHaveBeenCalledTimes(1)
    expect(lockOwnershipRowsForUserMock).toHaveBeenCalledWith('u1', txStub)
    expect(isOrganizationOwnerMock).toHaveBeenCalledWith('u1', txStub)
    expect(ownsOrganizationProjectMock).not.toHaveBeenCalled()
    expect(listCoMemberIdsMock).not.toHaveBeenCalled()
    expect(deletePersonalTasksMock).not.toHaveBeenCalled()
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('拥有组织项目的成员注销被拒：锁内复核项目所有权后不删除任何数据', async () => {
    const service = createService()
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      name: 'A',
      image: null,
    })
    ownsOrganizationProjectMock.mockResolvedValue(true)
    await expect(
      service.deleteAccount('u1', { confirmEmail: 'u1@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
    })
    expect(transactionRunMock).toHaveBeenCalledTimes(1)
    expect(lockOwnershipRowsForUserMock).toHaveBeenCalledWith('u1', txStub)
    expect(isOrganizationOwnerMock).toHaveBeenCalledWith('u1', txStub)
    expect(ownsOrganizationProjectMock).toHaveBeenCalledWith('u1', txStub)
    expect(listCoMemberIdsMock).not.toHaveBeenCalled()
    expect(deletePersonalTasksMock).not.toHaveBeenCalled()
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('普通成员注销在同一事务内锁行复核、读取共同成员并先删个人任务再删用户，成功后清理头像与缓存', async () => {
    const service = createService()
    const order: string[] = []
    findByIdMock.mockResolvedValue({
      id: 'u1',
      email: 'a@b.com',
      name: 'A',
      image: 'avatars/u1/a.webp',
    })
    lockOwnershipRowsForUserMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`lockOwnershipRowsForUser:${executor === txStub}`)
    })
    isOrganizationOwnerMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`isOrganizationOwner:${executor === txStub}`)
      return false
    })
    ownsOrganizationProjectMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`ownsOrganizationProject:${executor === txStub}`)
      return false
    })
    listCoMemberIdsMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`listCoMemberIds:${executor === txStub}`)
      return ['u2']
    })
    transactionRunMock.mockImplementation(async (fn: (tx: typeof txStub) => Promise<unknown>) => {
      order.push('transaction')
      return fn(txStub)
    })
    deletePersonalTasksMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`deletePersonalTasks:${executor === txStub}`)
    })
    deleteByIdMock.mockImplementation(async (_userId: string, executor: unknown) => {
      order.push(`deleteById:${executor === txStub}`)
      return true
    })
    invalidateUsersMock.mockResolvedValue(undefined)

    await expect(service.deleteAccount('u1', { confirmEmail: 'a@b.com' })).resolves.toBeNull()

    expect(order).toEqual([
      'transaction',
      'lockOwnershipRowsForUser:true',
      'isOrganizationOwner:true',
      'ownsOrganizationProject:true',
      'listCoMemberIds:true',
      'deletePersonalTasks:true',
      'deleteById:true',
    ])
    expect(transactionRunMock).toHaveBeenCalledTimes(1)
    expect(tryDeleteObjectMock).toHaveBeenCalledWith('avatars/u1/a.webp')
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2'])
  })

  it('listUserSummaries 只返回共同成员的摘要，不含 email，按传入顺序排列', async () => {
    const service = createService()
    listCoMemberIdsMock.mockResolvedValue(['u2'])
    listUsersByIdsMock.mockResolvedValue([
      { id: 'u2', email: 'b@b.com', name: '李四', image: 'avatars/u2/a.webp' },
    ])
    toPublicUrlMock.mockReturnValue('http://media.test/avatars/u2/a.webp')
    await expect(service.listUserSummaries('u9', ['u1', 'u2'])).resolves.toEqual([
      { id: 'u2', name: '李四', imageUrl: 'http://media.test/avatars/u2/a.webp' },
    ])
    expect(listUsersByIdsMock).toHaveBeenCalledWith(['u2'])
  })

  it('listUserSummaries 返回本人摘要', async () => {
    const service = createService()
    listCoMemberIdsMock.mockResolvedValue(['u2'])
    listUsersByIdsMock.mockResolvedValue([
      { id: 'u9', email: 'i@b.com', name: '本人', image: null },
    ])
    toPublicUrlMock.mockReturnValue(null)
    await expect(service.listUserSummaries('u9', ['u9'])).resolves.toEqual([
      { id: 'u9', name: '本人', imageUrl: null },
    ])
    expect(listUsersByIdsMock).toHaveBeenCalledWith(['u9'])
  })

  it('listUserSummaries 过滤后为空时返回 [] 且不发查询', async () => {
    const service = createService()
    listCoMemberIdsMock.mockResolvedValue([])
    await expect(service.listUserSummaries('u9', ['u1'])).resolves.toEqual([])
    expect(listUsersByIdsMock).not.toHaveBeenCalled()
  })
})

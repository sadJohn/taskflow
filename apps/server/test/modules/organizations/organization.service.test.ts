import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
import { ErrorCode, MessageKey } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CacheHelperService } from '../../../src/modules/cache/cache-helper.service.js'
import type { DashboardCacheService } from '../../../src/modules/cache/dashboard-cache.service.js'
import type { TaskCacheService } from '../../../src/modules/cache/task-cache.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type {
  OrganizationRepository,
  OrganizationWithRoleRow,
} from '../../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../../src/modules/organizations/organization.service.js'
import type {
  OrganizationMemberRepository,
  OrganizationMemberRow,
} from '../../../src/modules/organizations/organization-member.repository.js'
import { storageStub } from '../../helpers/storage-stub.js'

const {
  createWithOwnerMock,
  listByUserMock,
  findForUserMock,
  countOwnedByUserMock,
  countProjectsMock,
  updateByIdMock,
  deleteByIdMock,
  listByOrgMock,
  findRoleMock,
  addMemberMock,
  removeMemberMock,
  transferOwnershipMock,
  countOwnedProjectsMock,
  removeMemberWithProjectCleanupMock,
  invalidateUsersMock,
  dashboardInvalidateUsersMock,
} = vi.hoisted(() => ({
  createWithOwnerMock: vi.fn(),
  listByUserMock: vi.fn(),
  findForUserMock: vi.fn(),
  countOwnedByUserMock: vi.fn(),
  countProjectsMock: vi.fn(),
  updateByIdMock: vi.fn(),
  deleteByIdMock: vi.fn(),
  listByOrgMock: vi.fn(),
  findRoleMock: vi.fn(),
  addMemberMock: vi.fn(),
  removeMemberMock: vi.fn(),
  transferOwnershipMock: vi.fn(),
  countOwnedProjectsMock: vi.fn(),
  removeMemberWithProjectCleanupMock: vi.fn(),
  invalidateUsersMock: vi.fn(),
  dashboardInvalidateUsersMock: vi.fn(),
}))

const repository = {
  createWithOwner: createWithOwnerMock,
  listByUser: listByUserMock,
  findForUser: findForUserMock,
  countOwnedByUser: countOwnedByUserMock,
  countProjects: countProjectsMock,
  updateById: updateByIdMock,
  deleteById: deleteByIdMock,
} as unknown as OrganizationRepository
const memberRepository = {
  listByOrg: listByOrgMock,
  findRole: findRoleMock,
  addMember: addMemberMock,
  removeMember: removeMemberMock,
  transferOwnership: transferOwnershipMock,
  countOwnedProjects: countOwnedProjectsMock,
  removeMemberWithProjectCleanup: removeMemberWithProjectCleanupMock,
} as unknown as OrganizationMemberRepository
const taskCache = {
  invalidateUsers: invalidateUsersMock,
} as unknown as TaskCacheService
const dashboardCache = {
  invalidateUsers: dashboardInvalidateUsersMock,
} as unknown as DashboardCacheService
const txStub = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(txStub)),
} as unknown as DatabaseTransactionService
const service = new OrganizationService(
  repository,
  memberRepository,
  transactions,
  new CacheHelperService(taskCache, dashboardCache),
  storageStub,
)

const now = new Date('2027-01-02T10:00:00.000Z')

const ownerRow: OrganizationWithRoleRow = {
  id: 'o1',
  name: '周末徒步',
  description: null,
  role: 'owner',
  createdAt: now,
  updatedAt: now,
}

const memberRow: OrganizationMemberRow = {
  orgId: 'o1',
  userId: 'u2',
  email: 'u2@example.com',
  name: 'User 2',
  image: null,
  role: 'member',
  joinedAt: new Date('2027-01-02T11:00:00.000Z'),
}

beforeEach(() => {
  for (const mock of [
    createWithOwnerMock,
    listByUserMock,
    findForUserMock,
    countOwnedByUserMock,
    countProjectsMock,
    updateByIdMock,
    deleteByIdMock,
    listByOrgMock,
    findRoleMock,
    addMemberMock,
    removeMemberMock,
    transferOwnershipMock,
    countOwnedProjectsMock,
    removeMemberWithProjectCleanupMock,
    invalidateUsersMock,
    dashboardInvalidateUsersMock,
  ]) {
    mock.mockReset()
  }
  invalidateUsersMock.mockResolvedValue(undefined)
  dashboardInvalidateUsersMock.mockResolvedValue(undefined)
  countOwnedByUserMock.mockResolvedValue(0)
  countProjectsMock.mockResolvedValue(0)
  countOwnedProjectsMock.mockResolvedValue(0)
  vi.mocked(transactions.run).mockReset()
  vi.mocked(transactions.run).mockImplementation(async (fn) => fn(txStub))
})

describe('OrganizationService.create', () => {
  it('创建组织：事务内写入组织并自动成为 owner；超过 10 个已拥有组织报 LIMIT_REACHED', async () => {
    countOwnedByUserMock.mockResolvedValue(10)
    await expect(service.create('u1', { name: '组' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationLimitReached,
      messageKey: MessageKey.OrganizationLimitReached,
      status: HttpStatus.CONFLICT,
    })
    expect(createWithOwnerMock).not.toHaveBeenCalled()

    countOwnedByUserMock.mockResolvedValue(0)
    createWithOwnerMock.mockResolvedValue({
      id: 'o1',
      name: '组',
      description: null,
      createdAt: now,
      updatedAt: now,
    })
    await expect(service.create('u1', { name: ' 组 ', description: null })).resolves.toMatchObject({
      id: 'o1',
      role: 'owner',
    })
    expect(createWithOwnerMock).toHaveBeenCalledWith(
      { name: '组', description: null },
      'u1',
      txStub,
    )
  })

  it('省略 description 时存 null，返回完整 DTO', async () => {
    createWithOwnerMock.mockResolvedValue({
      id: 'o1',
      name: '组',
      description: null,
      createdAt: now,
      updatedAt: now,
    })

    const dto = await service.create('u1', { name: '  组  ' })

    expect(createWithOwnerMock).toHaveBeenCalledWith(
      { name: '组', description: null },
      'u1',
      txStub,
    )
    expect(dto).toEqual({
      id: 'o1',
      name: '组',
      description: null,
      role: 'owner',
      createdAt: '2027-01-02T10:00:00.000Z',
      updatedAt: '2027-01-02T10:00:00.000Z',
    })
  })

  it('第 10 个组织仍允许创建（仅 >= 10 时拒绝）', async () => {
    countOwnedByUserMock.mockResolvedValue(9)
    createWithOwnerMock.mockResolvedValue({
      id: 'o1',
      name: '组',
      description: null,
      createdAt: now,
      updatedAt: now,
    })

    await expect(service.create('u1', { name: '组' })).resolves.toMatchObject({ role: 'owner' })
    expect(createWithOwnerMock).toHaveBeenCalledTimes(1)
  })
})

describe('OrganizationService.list', () => {
  it('返回当前用户加入的组织及其角色', async () => {
    listByUserMock.mockResolvedValue([
      ownerRow,
      { ...ownerRow, id: 'o2', name: '读书会', role: 'member' },
    ])

    const result = await service.list('u1')

    expect(listByUserMock).toHaveBeenCalledWith('u1')
    expect(result).toEqual([
      {
        id: 'o1',
        name: '周末徒步',
        description: null,
        role: 'owner',
        createdAt: '2027-01-02T10:00:00.000Z',
        updatedAt: '2027-01-02T10:00:00.000Z',
      },
      {
        id: 'o2',
        name: '读书会',
        description: null,
        role: 'member',
        createdAt: '2027-01-02T10:00:00.000Z',
        updatedAt: '2027-01-02T10:00:00.000Z',
      },
    ])
  })
})

describe('OrganizationService 权限与组织 CRUD', () => {
  it('非成员读取/修改一律 NOT_FOUND；成员非 owner 修改/删除 FORBIDDEN', async () => {
    findForUserMock.mockResolvedValue(null)
    await expect(service.get('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    await expect(service.update('u1', 'o1', { name: '新名' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    await expect(service.remove('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateByIdMock).not.toHaveBeenCalled()
    expect(deleteByIdMock).not.toHaveBeenCalled()

    findForUserMock.mockResolvedValue({
      id: 'o1',
      role: 'member',
      name: '组',
      description: null,
      createdAt: now,
      updatedAt: now,
    })
    await expect(service.update('u1', 'o1', { name: '新名' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.remove('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(updateByIdMock).not.toHaveBeenCalled()
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('成员可读取组织详情并带角色', async () => {
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })

    await expect(service.get('u2', 'o1')).resolves.toMatchObject({ id: 'o1', role: 'member' })
    expect(findForUserMock).toHaveBeenCalledWith('o1', 'u2')
  })

  it('owner 更新组织仅传出现字段并返回更新后 DTO', async () => {
    findForUserMock.mockResolvedValue(ownerRow)
    updateByIdMock.mockResolvedValue({
      ...ownerRow,
      name: '新名',
      updatedAt: new Date('2027-01-02T12:00:00.000Z'),
    })

    const dto = await service.update('u1', 'o1', { name: ' 新名 ' })

    expect(updateByIdMock).toHaveBeenCalledWith('o1', { name: '新名' })
    expect(dto).toMatchObject({
      id: 'o1',
      name: '新名',
      role: 'owner',
      updatedAt: '2027-01-02T12:00:00.000Z',
    })

    updateByIdMock.mockResolvedValue(null)
    await expect(service.update('u1', 'o1', { description: null })).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })

  it('解散组织：存在项目时 ORGANIZATION_HAS_PROJECTS，否则删除', async () => {
    findForUserMock.mockResolvedValue(ownerRow)
    countProjectsMock.mockResolvedValue(1)

    await expect(service.remove('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationHasProjects,
      messageKey: MessageKey.OrganizationHasProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(deleteByIdMock).not.toHaveBeenCalled()

    countProjectsMock.mockResolvedValue(0)
    deleteByIdMock.mockResolvedValue(true)
    await expect(service.remove('u1', 'o1')).resolves.toBeUndefined()
    expect(deleteByIdMock).toHaveBeenCalledWith('o1')

    deleteByIdMock.mockResolvedValue(false)
    await expect(service.remove('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })
})

describe('OrganizationService.assertMember / isMember / listMembers', () => {
  it('assertMember 非成员抛 NOT_FOUND，成员返回角色；isMember 返回布尔值', async () => {
    findRoleMock.mockResolvedValue(null)
    await expect(service.assertMember('o1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    await expect(service.isMember('o1', 'u2')).resolves.toBe(false)

    findRoleMock.mockResolvedValue('owner')
    await expect(service.assertMember('o1', 'u1')).resolves.toBe('owner')
    await expect(service.isMember('o1', 'u1')).resolves.toBe(true)
  })

  it('listMembers 需先是成员，成员头像经 storage 转公开地址', async () => {
    findRoleMock.mockResolvedValue(null)
    await expect(service.listMembers('u3', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listByOrgMock).not.toHaveBeenCalled()

    findRoleMock.mockResolvedValue('member')
    listByOrgMock.mockResolvedValue([
      {
        ...memberRow,
        userId: 'u1',
        email: 'u1@example.com',
        name: 'User 1',
        image: 'avatars/u1/a.webp',
        role: 'owner',
      },
      memberRow,
    ])

    const result = await service.listMembers('u1', 'o1')

    expect(findRoleMock).toHaveBeenCalledWith('o1', 'u1', undefined)
    expect(listByOrgMock).toHaveBeenCalledWith('o1')
    expect(result).toEqual([
      {
        orgId: 'o1',
        userId: 'u1',
        email: 'u1@example.com',
        name: 'User 1',
        imageUrl: 'http://media.test/avatars/u1/a.webp',
        role: 'owner',
        joinedAt: '2027-01-02T11:00:00.000Z',
      },
      {
        orgId: 'o1',
        userId: 'u2',
        email: 'u2@example.com',
        name: 'User 2',
        imageUrl: null,
        role: 'member',
        joinedAt: '2027-01-02T11:00:00.000Z',
      },
    ])
  })
})

describe('OrganizationService.removeMember / leave', () => {
  it('退出/移除：owner 不能退出、owner 不能被移除、拥有组织项目时被拒，否则清理并失效缓存', async () => {
    // owner leave → ORGANIZATION_OWNER_CANNOT_LEAVE
    findRoleMock.mockResolvedValue('owner')
    await expect(service.leave('u1', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
      status: HttpStatus.CONFLICT,
    })

    // removeMember(self) → ORGANIZATION_OWNER_CANNOT_LEAVE
    findForUserMock.mockResolvedValue(ownerRow)
    await expect(service.removeMember('u1', 'o1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    // member leave 且 countOwnedProjects > 0 → ORGANIZATION_MEMBER_OWNS_PROJECTS
    findRoleMock.mockResolvedValue('member')
    countOwnedProjectsMock.mockResolvedValue(1)
    await expect(service.leave('u2', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    // 正常移除：removeMemberWithProjectCleanup 返回受影响用户 → taskCache/dashboardCache.invalidateUsers 被调用
    countOwnedProjectsMock.mockResolvedValue(0)
    findRoleMock.mockResolvedValue('member')
    removeMemberWithProjectCleanupMock.mockResolvedValue(['u2', 'u1', 'u3'])

    await service.removeMember('u1', 'o1', 'u2')

    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1', 'u3'])
    expect(dashboardInvalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1', 'u3'])
  })

  it('非 owner 调用 removeMember 先抛 FORBIDDEN；目标非成员抛 MEMBER_NOT_FOUND；目标为 owner 抛 OWNER_CANNOT_LEAVE', async () => {
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })
    await expect(service.removeMember('u2', 'o1', 'u3')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findRoleMock).not.toHaveBeenCalled()

    findForUserMock.mockResolvedValue(ownerRow)
    findRoleMock.mockResolvedValue(null)
    await expect(service.removeMember('u1', 'o1', 'u9')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })

    findRoleMock.mockResolvedValue('owner')
    await expect(service.removeMember('u1', 'o1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()
  })

  it('移除拥有组织项目的成员被拒', async () => {
    findForUserMock.mockResolvedValue(ownerRow)
    findRoleMock.mockResolvedValue('member')
    countOwnedProjectsMock.mockResolvedValue(2)

    await expect(service.removeMember('u1', 'o1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()
  })

  it('leave：非成员抛 NOT_FOUND；成员正常退出在事务内清理并失效受影响缓存', async () => {
    findRoleMock.mockResolvedValue(null)
    await expect(service.leave('u9', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })

    findRoleMock.mockResolvedValue('member')
    countOwnedProjectsMock.mockResolvedValue(0)
    removeMemberWithProjectCleanupMock.mockResolvedValue(['u2', 'u1'])

    await expect(service.leave('u2', 'o1')).resolves.toBeUndefined()

    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1'])
    expect(dashboardInvalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1'])
  })

  it('缓存失效抛错不影响 removeMember / leave 成功', async () => {
    findForUserMock.mockResolvedValue(ownerRow)
    findRoleMock.mockResolvedValue('member')
    countOwnedProjectsMock.mockResolvedValue(0)
    removeMemberWithProjectCleanupMock.mockResolvedValue(['u2'])
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.removeMember('u1', 'o1', 'u2')).resolves.toBeUndefined()

    removeMemberWithProjectCleanupMock.mockResolvedValue(['u1'])
    dashboardInvalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.leave('u1', 'o1')).resolves.toBeUndefined()
  })
})

describe('OrganizationService.transferOwnership', () => {
  it('转让所有权：目标必须是组织成员；成功后旧 owner 变为 member；目标是自己幂等', async () => {
    // 非 owner → FORBIDDEN
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })
    await expect(service.transferOwnership('u2', 'o1', { userId: 'u1' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })

    // findRole 返回 null → OrganizationMemberNotFound
    findForUserMock.mockResolvedValue(ownerRow)
    findRoleMock.mockResolvedValue(null)
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u9' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(transferOwnershipMock).not.toHaveBeenCalled()

    // 目标是自己 → 幂等返回当前组织 DTO
    findRoleMock.mockResolvedValue('owner')
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u1' })).resolves.toMatchObject({
      id: 'o1',
      role: 'owner',
    })
    expect(transferOwnershipMock).not.toHaveBeenCalled()

    // 正常转让调用 transferOwnership 于事务内，返回 dto.role === 'member'
    findRoleMock.mockResolvedValue('member')
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u2' })).resolves.toMatchObject({
      id: 'o1',
      name: '周末徒步',
      role: 'member',
    })
    expect(transferOwnershipMock).toHaveBeenCalledWith('o1', 'u1', 'u2', txStub)
    expect(invalidateUsersMock).not.toHaveBeenCalled()
  })
})

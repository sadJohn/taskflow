import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
import {
  ErrorCode,
  MessageKey,
  ORGANIZATION_INVITATION_TTL_MS,
  type OrganizationInvitationDto,
} from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CacheHelperService } from '../../../src/modules/cache/cache-helper.service.js'
import type { DashboardCacheService } from '../../../src/modules/cache/dashboard-cache.service.js'
import type { TaskCacheService } from '../../../src/modules/cache/task-cache.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import { OwnershipNotifier } from '../../../src/modules/notifications/ownership-notifier.service.js'
import type {
  OrganizationRepository,
  OrganizationWithRoleRow,
} from '../../../src/modules/organizations/organization.repository.js'
import { OrganizationService } from '../../../src/modules/organizations/organization.service.js'
import {
  resolveInvitationStatus,
  toOrganizationInvitationDto,
} from '../../../src/modules/organizations/organization-invitation.mapper.js'
import type {
  OrganizationInvitationRepository,
  OrganizationInvitationRow,
  OrganizationInvitationWithMetaRow,
} from '../../../src/modules/organizations/organization-invitation.repository.js'
import type {
  OrganizationMemberRepository,
  OrganizationMemberRow,
} from '../../../src/modules/organizations/organization-member.repository.js'
import { storageStub } from '../../helpers/storage-stub.js'

const {
  createWithOwnerMock,
  listByUserMock,
  findForUserMock,
  findByIdForUpdateMock,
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
  findOwnerUserIdMock,
  invalidateUsersMock,
  dashboardInvalidateUsersMock,
  invitationCreateMock,
  invitationFindByTokenMock,
  invitationFindRowForUpdateByTokenMock,
  invitationFindByIdMock,
  invitationListPendingByOrgMock,
  invitationMarkAcceptedMock,
  invitationMarkRevokedMock,
} = vi.hoisted(() => ({
  createWithOwnerMock: vi.fn(),
  listByUserMock: vi.fn(),
  findForUserMock: vi.fn(),
  findByIdForUpdateMock: vi.fn(),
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
  findOwnerUserIdMock: vi.fn(),
  invalidateUsersMock: vi.fn(),
  dashboardInvalidateUsersMock: vi.fn(),
  invitationCreateMock: vi.fn(),
  invitationFindByTokenMock: vi.fn(),
  invitationFindRowForUpdateByTokenMock: vi.fn(),
  invitationFindByIdMock: vi.fn(),
  invitationListPendingByOrgMock: vi.fn(),
  invitationMarkAcceptedMock: vi.fn(),
  invitationMarkRevokedMock: vi.fn(),
}))

const repository = {
  createWithOwner: createWithOwnerMock,
  listByUser: listByUserMock,
  findForUser: findForUserMock,
  findByIdForUpdate: findByIdForUpdateMock,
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
  findOwnerUserId: findOwnerUserIdMock,
} as unknown as OrganizationMemberRepository
const invitationRepository = {
  create: invitationCreateMock,
  findByToken: invitationFindByTokenMock,
  findRowForUpdateByToken: invitationFindRowForUpdateByTokenMock,
  findById: invitationFindByIdMock,
  listPendingByOrg: invitationListPendingByOrgMock,
  markAccepted: invitationMarkAcceptedMock,
  markRevoked: invitationMarkRevokedMock,
} as unknown as OrganizationInvitationRepository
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
const ownershipOutbox = {
  stage: vi.fn(async () => 'outbox-1'),
  publish: vi.fn(async () => undefined),
}
const service = new OrganizationService(
  repository,
  memberRepository,
  transactions,
  new CacheHelperService(taskCache, dashboardCache),
  storageStub,
  invitationRepository,
  new OwnershipNotifier(ownershipOutbox as unknown as NotificationOutboxService),
)

const now = new Date('2027-01-02T10:00:00.000Z')

const orgRow = {
  id: 'o1',
  name: '周末徒步',
  description: null,
  createdAt: now,
  updatedAt: now,
}

const ownerRow: OrganizationWithRoleRow = {
  ...orgRow,
  role: 'owner',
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
    findByIdForUpdateMock,
    countOwnedByUserMock,
    countProjectsMock,
    updateByIdMock,
    deleteByIdMock,
    listByOrgMock,
    findRoleMock,
    addMemberMock,
    removeMemberMock,
    findOwnerUserIdMock,
    transferOwnershipMock,
    countOwnedProjectsMock,
    removeMemberWithProjectCleanupMock,
    invalidateUsersMock,
    dashboardInvalidateUsersMock,
    invitationCreateMock,
    invitationFindByTokenMock,
    invitationFindRowForUpdateByTokenMock,
    invitationFindByIdMock,
    invitationListPendingByOrgMock,
    invitationMarkAcceptedMock,
    invitationMarkRevokedMock,
  ]) {
    mock.mockReset()
  }
  ownershipOutbox.stage.mockClear()
  ownershipOutbox.publish.mockClear()
  invalidateUsersMock.mockResolvedValue(undefined)
  dashboardInvalidateUsersMock.mockResolvedValue(undefined)
  findByIdForUpdateMock.mockResolvedValue(orgRow)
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
    await expect(service.removeMember('u1', 'o1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
      messageKey: MessageKey.OrganizationOwnerCannotLeave,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    // member leave 且锁内复核拥有组织项目 → ORGANIZATION_MEMBER_OWNS_PROJECTS
    findRoleMock.mockReset()
    findRoleMock.mockResolvedValue('member')
    removeMemberWithProjectCleanupMock.mockResolvedValue({ status: 'owns_projects' })
    await expect(service.leave('u2', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)

    // 正常移除：锁内校验调用者 owner / 目标 member，清理返回受影响用户 → taskCache/dashboardCache.invalidateUsers 被调用
    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('member')
    removeMemberWithProjectCleanupMock.mockResolvedValue({
      status: 'removed',
      affectedUserIds: ['u2', 'u1', 'u3'],
      unassignedTaskCount: 2,
    })

    await service.removeMember('u1', 'o1', 'u2')

    expect(findByIdForUpdateMock).toHaveBeenCalledWith('o1', txStub)
    expect(findRoleMock).toHaveBeenCalledWith('o1', 'u1', txStub)
    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1', 'u3'])
    expect(dashboardInvalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1', 'u3'])
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      txStub,
      expect.objectContaining({
        recipientId: 'u2',
        type: 'organization_member_removed',
        taskId: null,
        data: { organizationName: '周末徒步', unassignedCount: 2 },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('非 owner 调用 removeMember 先抛 FORBIDDEN；目标非成员抛 MEMBER_NOT_FOUND；目标为 owner 抛 OWNER_CANNOT_LEAVE', async () => {
    findRoleMock.mockResolvedValue('member')
    await expect(service.removeMember('u2', 'o1', 'u3')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    // 仅查询调用者角色一次，不进入目标校验
    expect(findRoleMock).toHaveBeenCalledTimes(1)
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce(null)
    await expect(service.removeMember('u1', 'o1', 'u9')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('owner')
    await expect(service.removeMember('u1', 'o1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.OrganizationOwnerCannotLeave,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()
  })

  it('移除拥有组织项目的成员被拒', async () => {
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('member')
    removeMemberWithProjectCleanupMock.mockResolvedValue({ status: 'owns_projects' })

    await expect(service.removeMember('u1', 'o1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberOwnsProjects,
      messageKey: MessageKey.OrganizationMemberOwnsProjects,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invalidateUsersMock).not.toHaveBeenCalled()
  })

  it('leave：非成员/组织不存在抛 NOT_FOUND；成员正常退出在事务内清理并失效受影响缓存', async () => {
    findRoleMock.mockResolvedValue(null)
    await expect(service.leave('u9', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(removeMemberWithProjectCleanupMock).not.toHaveBeenCalled()

    findByIdForUpdateMock.mockResolvedValueOnce(null)
    await expect(service.leave('u2', 'o1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })

    findRoleMock.mockResolvedValue('member')
    findOwnerUserIdMock.mockResolvedValue('u1')
    removeMemberWithProjectCleanupMock.mockResolvedValue({
      status: 'removed',
      affectedUserIds: ['u2', 'u1'],
      unassignedTaskCount: 0,
    })

    await expect(service.leave('u2', 'o1')).resolves.toBeUndefined()

    expect(findByIdForUpdateMock).toHaveBeenCalledWith('o1', txStub)
    expect(findRoleMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(removeMemberWithProjectCleanupMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1'])
    expect(dashboardInvalidateUsersMock).toHaveBeenCalledWith(['u2', 'u1'])
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      txStub,
      expect.objectContaining({
        recipientId: 'u1',
        type: 'organization_member_left',
        data: { organizationName: '周末徒步', actorId: 'u2' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('缓存失效抛错不影响 removeMember / leave 成功', async () => {
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('member')
    removeMemberWithProjectCleanupMock.mockResolvedValue({
      status: 'removed',
      affectedUserIds: ['u2'],
      unassignedTaskCount: 1,
    })
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.removeMember('u1', 'o1', 'u2')).resolves.toBeUndefined()

    findRoleMock.mockReset()
    findRoleMock.mockResolvedValue('member')
    findOwnerUserIdMock.mockResolvedValue('u1')
    removeMemberWithProjectCleanupMock.mockResolvedValue({
      status: 'removed',
      affectedUserIds: ['u1'],
      unassignedTaskCount: 0,
    })
    dashboardInvalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.leave('u1', 'o1')).resolves.toBeUndefined()
  })
})

describe('OrganizationService.transferOwnership', () => {
  it('转让所有权：目标必须是组织成员；成功后旧 owner 变为 member；目标是自己幂等', async () => {
    // 非 owner → FORBIDDEN
    findRoleMock.mockResolvedValue('member')
    await expect(service.transferOwnership('u2', 'o1', { userId: 'u1' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(transferOwnershipMock).not.toHaveBeenCalled()

    // 目标非成员 → OrganizationMemberNotFound
    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce(null)
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u9' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationMemberNotFound,
      messageKey: MessageKey.OrganizationMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(transferOwnershipMock).not.toHaveBeenCalled()

    // 目标是自己 → 幂等返回当前组织 DTO
    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('owner')
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u1' })).resolves.toMatchObject({
      id: 'o1',
      role: 'owner',
    })
    expect(transferOwnershipMock).not.toHaveBeenCalled()

    // 正常转让调用 transferOwnership 于事务内，返回 dto.role === 'member'
    findRoleMock.mockReset()
    findRoleMock.mockResolvedValueOnce('owner').mockResolvedValueOnce('member')
    await expect(service.transferOwnership('u1', 'o1', { userId: 'u2' })).resolves.toMatchObject({
      id: 'o1',
      name: '周末徒步',
      role: 'member',
    })
    expect(findByIdForUpdateMock).toHaveBeenCalledWith('o1', txStub)
    expect(transferOwnershipMock).toHaveBeenCalledWith('o1', 'u1', 'u2', txStub)
    expect(invalidateUsersMock).not.toHaveBeenCalled()
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      txStub,
      expect.objectContaining({
        recipientId: 'u2',
        type: 'organization_ownership_transferred',
        data: { organizationName: '周末徒步', actorId: 'u1' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })
})

function invitationRow(
  overrides: Partial<OrganizationInvitationRow> = {},
): OrganizationInvitationRow {
  return {
    id: 'i1',
    orgId: 'o1',
    inviterId: 'u1',
    token: 'tok-1',
    expiresAt: new Date(Date.now() + 60_000),
    acceptedAt: null,
    acceptedByUserId: null,
    revokedAt: null,
    createdAt: now,
    ...overrides,
  }
}

function invitationMetaRow(
  overrides: Partial<OrganizationInvitationWithMetaRow> = {},
): OrganizationInvitationWithMetaRow {
  return {
    ...invitationRow(),
    organizationName: '周末徒步',
    inviterName: 'User 1',
    ...overrides,
  }
}

const invitationInvalidMatch = {
  code: ErrorCode.OrganizationInvitationInvalid,
  messageKey: MessageKey.OrganizationInvitationInvalid,
  status: HttpStatus.NOT_FOUND,
}

describe('organization-invitation.mapper', () => {
  it('resolveInvitationStatus：accepted 优先于 revoked / expired；expired 边界为 <= now', () => {
    const fixedNow = new Date('2027-01-02T10:00:00.000Z')

    expect(
      resolveInvitationStatus(
        invitationRow({ expiresAt: new Date('2027-01-02T10:00:00.000Z') }),
        fixedNow,
      ),
    ).toBe('expired')
    expect(
      resolveInvitationStatus(
        invitationRow({ expiresAt: new Date('2027-01-02T10:00:00.001Z') }),
        fixedNow,
      ),
    ).toBe('pending')
    expect(
      resolveInvitationStatus(
        invitationRow({ revokedAt: fixedNow, expiresAt: new Date('2026-01-01T00:00:00.000Z') }),
        fixedNow,
      ),
    ).toBe('revoked')
    expect(
      resolveInvitationStatus(
        invitationRow({
          acceptedAt: fixedNow,
          revokedAt: fixedNow,
          expiresAt: new Date('2026-01-01T00:00:00.000Z'),
        }),
        fixedNow,
      ),
    ).toBe('accepted')
  })

  it('toOrganizationInvitationDto 输出 ISO 时间、状态与邀请人名称', () => {
    const fixedNow = new Date('2027-01-02T10:00:00.000Z')
    const row = invitationRow({
      token: 'tok-1',
      expiresAt: new Date('2027-01-09T10:00:00.000Z'),
      createdAt: new Date('2027-01-02T09:00:00.000Z'),
    })

    expect(toOrganizationInvitationDto({ ...row, inviterName: 'User 1' }, fixedNow)).toEqual({
      id: 'i1',
      orgId: 'o1',
      token: 'tok-1',
      status: 'pending',
      expiresAt: '2027-01-09T10:00:00.000Z',
      createdAt: '2027-01-02T09:00:00.000Z',
      inviterId: 'u1',
      inviterName: 'User 1',
    })
  })
})

describe('OrganizationService 邀请管理（创建/列表/撤销）', () => {
  it('仅 owner 可创建/列出邀请；token 为 43 位 base64url，7 天后过期', async () => {
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })
    await expect(service.createInvitation('u2', 'o1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    await expect(service.listInvitations('u2', 'o1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(invitationCreateMock).not.toHaveBeenCalled()
    expect(invitationListPendingByOrgMock).not.toHaveBeenCalled()

    findForUserMock.mockResolvedValue(ownerRow)
    invitationCreateMock.mockImplementation(
      async (input: { orgId: string; inviterId: string; token: string; expiresAt: Date }) =>
        invitationRow({ ...input, createdAt: new Date() }),
    )

    const before = Date.now()
    const created = await service.createInvitation('u1', 'o1')
    const after = Date.now()

    expect(invitationCreateMock).toHaveBeenCalledTimes(1)
    const input = invitationCreateMock.mock.calls[0]?.[0] as {
      orgId: string
      inviterId: string
      token: string
      expiresAt: Date
    }
    expect(input.orgId).toBe('o1')
    expect(input.inviterId).toBe('u1')
    expect(input.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(input.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + ORGANIZATION_INVITATION_TTL_MS,
    )
    expect(input.expiresAt.getTime()).toBeLessThanOrEqual(after + ORGANIZATION_INVITATION_TTL_MS)
    expect(created).toMatchObject({
      id: 'i1',
      orgId: 'o1',
      token: input.token,
      status: 'pending',
      inviterId: 'u1',
      inviterName: null,
    })
    expect(created.expiresAt).toBe(input.expiresAt.toISOString())
  })

  it('listInvitations 仅映射待接受邀请并按 createdAt desc 返回', async () => {
    findForUserMock.mockResolvedValue(ownerRow)
    const older = invitationMetaRow({
      id: 'i1',
      token: 'tok-1',
      createdAt: new Date('2027-01-02T09:00:00.000Z'),
    })
    const newer = invitationMetaRow({
      id: 'i2',
      token: 'tok-2',
      inviterName: null,
      createdAt: new Date('2027-01-02T10:00:00.000Z'),
    })
    invitationListPendingByOrgMock.mockResolvedValue([newer, older])

    const result = await service.listInvitations('u1', 'o1')

    expect(invitationListPendingByOrgMock).toHaveBeenCalledWith('o1', expect.any(Date))
    const expected: OrganizationInvitationDto[] = [
      {
        id: 'i2',
        orgId: 'o1',
        token: 'tok-2',
        status: 'pending',
        expiresAt: newer.expiresAt.toISOString(),
        createdAt: '2027-01-02T10:00:00.000Z',
        inviterId: 'u1',
        inviterName: null,
      },
      {
        id: 'i1',
        orgId: 'o1',
        token: 'tok-1',
        status: 'pending',
        expiresAt: older.expiresAt.toISOString(),
        createdAt: '2027-01-02T09:00:00.000Z',
        inviterId: 'u1',
        inviterName: 'User 1',
      },
    ]
    expect(result).toEqual(expected)
  })

  it('撤销邀请：不存在抛 INVITATION_INVALID，非成员 NOT_FOUND，非 owner FORBIDDEN，已接受/已撤销不可撤销', async () => {
    invitationFindByIdMock.mockResolvedValue(null)
    await expect(service.revokeInvitation('u1', 'i1')).rejects.toMatchObject(invitationInvalidMatch)

    invitationFindByIdMock.mockResolvedValue(invitationRow())
    findForUserMock.mockResolvedValue(null)
    await expect(service.revokeInvitation('u3', 'i1')).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })
    await expect(service.revokeInvitation('u2', 'i1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(invitationMarkRevokedMock).not.toHaveBeenCalled()

    findForUserMock.mockResolvedValue(ownerRow)
    invitationMarkRevokedMock.mockResolvedValue(false)
    await expect(service.revokeInvitation('u1', 'i1')).rejects.toMatchObject(invitationInvalidMatch)

    invitationMarkRevokedMock.mockResolvedValue(true)
    await expect(service.revokeInvitation('u1', 'i1')).resolves.toBeUndefined()
    expect(invitationMarkRevokedMock).toHaveBeenLastCalledWith('i1')
  })
})

describe('OrganizationService.previewInvitation', () => {
  it('返回组织名、邀请人、状态与过期时间；不存在抛 INVITATION_INVALID', async () => {
    invitationFindByTokenMock.mockResolvedValue(null)
    await expect(service.previewInvitation('missing')).rejects.toMatchObject(invitationInvalidMatch)

    const expired = invitationMetaRow({
      token: 'tok-expired',
      expiresAt: new Date(Date.now() - 60_000),
      organizationName: '周末徒步',
      inviterName: 'User 1',
    })
    invitationFindByTokenMock.mockResolvedValue(expired)
    await expect(service.previewInvitation('tok-expired')).resolves.toEqual({
      organizationId: 'o1',
      organizationName: '周末徒步',
      inviterName: 'User 1',
      status: 'expired',
      expiresAt: expired.expiresAt.toISOString(),
    })
    expect(invitationFindByTokenMock).toHaveBeenCalledWith('tok-expired')

    invitationFindByTokenMock.mockResolvedValue(
      invitationMetaRow({ token: 'tok-pending', inviterName: null }),
    )
    await expect(service.previewInvitation('tok-pending')).resolves.toMatchObject({
      status: 'pending',
      inviterName: null,
    })
  })
})

describe('OrganizationService.acceptInvitation', () => {
  it('token 不存在、已过期、已撤销、被他人接受均抛 INVITATION_INVALID', async () => {
    invitationFindRowForUpdateByTokenMock.mockResolvedValue(null)
    await expect(service.acceptInvitation('u2', 'missing')).rejects.toMatchObject(
      invitationInvalidMatch,
    )
    expect(invitationFindRowForUpdateByTokenMock).toHaveBeenLastCalledWith('missing', txStub)

    invitationFindRowForUpdateByTokenMock.mockResolvedValue(
      invitationRow({ expiresAt: new Date(Date.now() - 60_000) }),
    )
    await expect(service.acceptInvitation('u2', 'tok-1')).rejects.toMatchObject(
      invitationInvalidMatch,
    )

    invitationFindRowForUpdateByTokenMock.mockResolvedValue(
      invitationRow({ revokedAt: new Date() }),
    )
    await expect(service.acceptInvitation('u2', 'tok-1')).rejects.toMatchObject(
      invitationInvalidMatch,
    )

    invitationFindRowForUpdateByTokenMock.mockResolvedValue(
      invitationRow({ acceptedAt: new Date(), acceptedByUserId: 'u3' }),
    )
    await expect(service.acceptInvitation('u2', 'tok-1')).rejects.toMatchObject(
      invitationInvalidMatch,
    )

    expect(addMemberMock).not.toHaveBeenCalled()
    expect(invitationMarkAcceptedMock).not.toHaveBeenCalled()
  })

  it('已接受且接受者本人幂等返回组织 DTO；若已退出组织则 INVITATION_INVALID', async () => {
    invitationFindRowForUpdateByTokenMock.mockResolvedValue(
      invitationRow({ acceptedAt: new Date(), acceptedByUserId: 'u2' }),
    )
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })

    await expect(service.acceptInvitation('u2', 'tok-1')).resolves.toMatchObject({
      id: 'o1',
      role: 'member',
    })
    expect(findForUserMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(addMemberMock).not.toHaveBeenCalled()
    expect(invitationMarkAcceptedMock).not.toHaveBeenCalled()

    findForUserMock.mockResolvedValue(null)
    await expect(service.acceptInvitation('u2', 'tok-1')).rejects.toMatchObject(
      invitationInvalidMatch,
    )
  })

  it('pending + 已是成员：不重复插入，仍标记 accepted 并返回现有角色', async () => {
    invitationFindRowForUpdateByTokenMock.mockResolvedValue(invitationRow())
    findRoleMock.mockResolvedValue('member')
    findOwnerUserIdMock.mockResolvedValue('u1')
    invitationMarkAcceptedMock.mockResolvedValue(true)
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })

    await expect(service.acceptInvitation('u2', 'tok-1')).resolves.toMatchObject({
      id: 'o1',
      role: 'member',
    })

    expect(findRoleMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(addMemberMock).not.toHaveBeenCalled()
    expect(invitationMarkAcceptedMock).toHaveBeenCalledWith('i1', 'u2', expect.any(Date), txStub)
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      txStub,
      expect.objectContaining({
        recipientId: 'u1',
        type: 'organization_member_joined',
        data: { organizationName: '周末徒步', actorId: 'u2' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('pending + 新用户：插入成员、标记 accepted 并返回 member；addMember 并发返回 null 仍成功', async () => {
    invitationFindRowForUpdateByTokenMock.mockResolvedValue(invitationRow())
    findRoleMock.mockResolvedValue(null)
    findOwnerUserIdMock.mockResolvedValue('u1')
    addMemberMock.mockResolvedValue(null)
    invitationMarkAcceptedMock.mockResolvedValue(true)
    findForUserMock.mockResolvedValue({ ...ownerRow, role: 'member' })

    await expect(service.acceptInvitation('u2', 'tok-1')).resolves.toEqual({
      id: 'o1',
      name: '周末徒步',
      description: null,
      role: 'member',
      createdAt: '2027-01-02T10:00:00.000Z',
      updatedAt: '2027-01-02T10:00:00.000Z',
    })

    expect(addMemberMock).toHaveBeenCalledTimes(1)
    expect(addMemberMock).toHaveBeenCalledWith('o1', 'u2', txStub)
    expect(invitationMarkAcceptedMock).toHaveBeenCalledWith('i1', 'u2', expect.any(Date), txStub)
  })

  it('pending 但 markAccepted 返回 false（并发抢先接受）抛 INVITATION_INVALID 触发回滚', async () => {
    invitationFindRowForUpdateByTokenMock.mockResolvedValue(invitationRow())
    findRoleMock.mockResolvedValue(null)
    addMemberMock.mockResolvedValue({ joinedAt: new Date() })
    invitationMarkAcceptedMock.mockResolvedValue(false)

    await expect(service.acceptInvitation('u2', 'tok-1')).rejects.toMatchObject(
      invitationInvalidMatch,
    )
    expect(findForUserMock).not.toHaveBeenCalled()
  })
})

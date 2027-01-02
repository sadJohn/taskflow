import { HttpStatus } from '@nestjs/common'
import type { DbTransaction } from '@repo/db'
import { type CreateProjectInput, ErrorCode, MessageKey, type ProjectListQuery } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import type {
  ActivityRepository,
  ActivityWithActorRow,
} from '../../../src/modules/activities/activity.repository.js'
import { CacheHelperService } from '../../../src/modules/cache/cache-helper.service.js'
import type { DashboardCacheService } from '../../../src/modules/cache/dashboard-cache.service.js'
import type { TaskCacheService } from '../../../src/modules/cache/task-cache.service.js'
import type { DatabaseTransactionService } from '../../../src/modules/database/database-transaction.service.js'
import type { IdempotencyService } from '../../../src/modules/idempotency/idempotency.service.js'
import type { NotificationOutboxService } from '../../../src/modules/notifications/outbox/notification-outbox.service.js'
import { OwnershipNotifier } from '../../../src/modules/notifications/ownership-notifier.service.js'
import type { OrganizationService } from '../../../src/modules/organizations/organization.service.js'
import type {
  CreateProjectRecord,
  ProjectRepository,
  ProjectWithRoleRow,
  UpdateProjectRecord,
} from '../../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../../src/modules/projects/project.service.js'
import type {
  ProjectMemberRepository,
  ProjectMemberRow,
} from '../../../src/modules/projects/project-member.repository.js'
import { storageStub } from '../../helpers/storage-stub.js'

const {
  createWithOwnerMock,
  listVisibleToUserMock,
  findVisibleByIdMock,
  findAccessibleRoleMock,
  findByIdForUpdateMock,
  updateByIdMock,
  updateOwnerIdMock,
  deleteByIdMock,
  listByProjectMock,
  findUserByEmailMock,
  addMemberMock,
  removeMemberMock,
  findMemberRoleMock,
  transferOwnershipMock,
  listUserIdsByProjectMock,
  listActivitiesByProjectMock,
  invalidateUsersMock,
  dashboardInvalidateUsersMock,
  assertMemberMock,
  isMemberMock,
} = vi.hoisted(() => ({
  createWithOwnerMock: vi.fn(),
  listVisibleToUserMock: vi.fn(),
  findVisibleByIdMock: vi.fn(),
  findAccessibleRoleMock: vi.fn(),
  findByIdForUpdateMock: vi.fn(),
  updateByIdMock: vi.fn(),
  updateOwnerIdMock: vi.fn(),
  deleteByIdMock: vi.fn(),
  listByProjectMock: vi.fn(),
  findUserByEmailMock: vi.fn(),
  addMemberMock: vi.fn(),
  removeMemberMock: vi.fn(),
  findMemberRoleMock: vi.fn(),
  transferOwnershipMock: vi.fn(),
  listUserIdsByProjectMock: vi.fn(),
  listActivitiesByProjectMock: vi.fn(),
  invalidateUsersMock: vi.fn(),
  dashboardInvalidateUsersMock: vi.fn(),
  assertMemberMock: vi.fn(),
  isMemberMock: vi.fn(),
}))

const repository = {
  createWithOwner: createWithOwnerMock,
  listVisibleToUser: listVisibleToUserMock,
  findVisibleById: findVisibleByIdMock,
  findAccessibleRole: findAccessibleRoleMock,
  findByIdForUpdate: findByIdForUpdateMock,
  updateById: updateByIdMock,
  updateOwnerId: updateOwnerIdMock,
  deleteById: deleteByIdMock,
} as unknown as ProjectRepository
const memberRepository = {
  listByProject: listByProjectMock,
  findUserByEmail: findUserByEmailMock,
  addMember: addMemberMock,
  removeMember: removeMemberMock,
  findMemberRole: findMemberRoleMock,
  transferOwnership: transferOwnershipMock,
  listUserIdsByProject: listUserIdsByProjectMock,
} as unknown as ProjectMemberRepository
const organizations = {
  assertMember: assertMemberMock,
  isMember: isMemberMock,
} as unknown as OrganizationService
const activityRepository = {
  listByProject: listActivitiesByProjectMock,
} as unknown as ActivityRepository
const taskCache = {
  invalidateUsers: invalidateUsersMock,
} as unknown as TaskCacheService
const dashboardCache = {
  invalidateUsers: dashboardInvalidateUsersMock,
} as unknown as DashboardCacheService
const tx = { id: 'tx' } as unknown as DbTransaction
const transactions = {
  run: vi.fn(async (fn: (t: DbTransaction) => Promise<unknown>) => fn(tx)),
} as unknown as DatabaseTransactionService
const idempotency = {} as unknown as IdempotencyService
const ownershipOutbox = {
  stage: vi.fn(async () => 'outbox-1'),
  publish: vi.fn(async () => undefined),
}
const service = new ProjectService(
  repository,
  memberRepository,
  activityRepository,
  new CacheHelperService(taskCache, dashboardCache),
  transactions,
  idempotency,
  storageStub,
  organizations,
  new OwnershipNotifier(ownershipOutbox as unknown as NotificationOutboxService),
)

beforeEach(() => {
  ownershipOutbox.stage.mockClear()
  ownershipOutbox.publish.mockClear()
  invalidateUsersMock.mockReset()
  dashboardInvalidateUsersMock.mockReset()
  listUserIdsByProjectMock.mockReset()
  assertMemberMock.mockReset()
  isMemberMock.mockReset()
  findByIdForUpdateMock.mockReset()
  invalidateUsersMock.mockResolvedValue(undefined)
  dashboardInvalidateUsersMock.mockResolvedValue(undefined)
  listUserIdsByProjectMock.mockResolvedValue([])
  assertMemberMock.mockResolvedValue('member')
  isMemberMock.mockResolvedValue(true)
  vi.mocked(transactions.run).mockReset()
  vi.mocked(transactions.run).mockImplementation(async (fn) => fn(tx))
})

const baseRow: ProjectWithRoleRow = {
  id: 'p1',
  ownerId: 'u1',
  name: '协作项目',
  description: null,
  orgId: null,
  status: 'active',
  role: 'owner',
  createdAt: new Date('2026-12-19T10:00:00.000Z'),
  updatedAt: new Date('2026-12-19T10:00:00.000Z'),
}

const memberRow: ProjectMemberRow = {
  projectId: 'p1',
  userId: 'u2',
  email: 'u2@example.com',
  name: 'User 2',
  image: null,
  role: 'member',
  joinedAt: new Date('2026-12-19T11:00:00.000Z'),
}

describe('ProjectService.create', () => {
  beforeEach(() => {
    createWithOwnerMock.mockReset()
  })

  it('以认证用户为 owner 写入项目并返回 owner 角色 DTO', async () => {
    createWithOwnerMock.mockImplementation(async (record: CreateProjectRecord) => ({
      ...baseRow,
      ...record,
      role: undefined,
    }))
    const input: CreateProjectInput = {
      name: '  项目  ',
      description: undefined,
      status: 'active',
      orgId: null,
    }

    const dto = await service.create('u1', input)

    expect(createWithOwnerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'u1',
        name: '项目',
        description: null,
        orgId: null,
        status: 'active',
      }),
      tx,
    )
    expect(createWithOwnerMock.mock.calls[0]?.[0]).not.toHaveProperty('id')
    expect(dto).toEqual({
      id: 'p1',
      ownerId: 'u1',
      name: '项目',
      description: null,
      orgId: null,
      status: 'active',
      role: 'owner',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
    })
  })

  it('createWithOwner 抛错时错误透传且不返回 DTO', async () => {
    createWithOwnerMock.mockRejectedValue(new Error('project insert failed'))

    await expect(
      service.create('u1', {
        name: '失败项目',
        description: undefined,
        status: 'active',
        orgId: null,
      }),
    ).rejects.toThrow('project insert failed')
  })

  it('组织项目创建必须先是组织成员；个人项目不触碰组织服务', async () => {
    assertMemberMock.mockRejectedValue(
      new BusinessException(ErrorCode.OrganizationNotFound, MessageKey.OrganizationNotFound),
    )
    const orgInput: CreateProjectInput = {
      name: '组织项目',
      description: null,
      status: 'active',
      orgId: 'o1',
    }

    await expect(service.create('u1', orgInput)).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
      messageKey: MessageKey.OrganizationNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(assertMemberMock).toHaveBeenCalledWith('o1', 'u1', tx)
    expect(createWithOwnerMock).not.toHaveBeenCalled()

    assertMemberMock.mockResolvedValue('member')
    createWithOwnerMock.mockImplementation(async (record: CreateProjectRecord) => ({
      ...baseRow,
      ...record,
      role: undefined,
    }))
    const dto = await service.create('u1', orgInput)
    expect(createWithOwnerMock).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'u1', orgId: 'o1' }),
      tx,
    )
    expect(dto.orgId).toBe('o1')

    assertMemberMock.mockClear()
    const personalDto = await service.create('u1', { ...orgInput, orgId: null })
    expect(assertMemberMock).not.toHaveBeenCalled()
    expect(personalDto.orgId).toBeNull()
  })
})

describe('ProjectService.list', () => {
  beforeEach(() => {
    listVisibleToUserMock.mockReset()
  })

  it('把 userId 与查询条件传给仓储并组装带角色的分页 DTO', async () => {
    listVisibleToUserMock.mockResolvedValue({
      items: [
        { ...baseRow, id: 'p2', name: '项目二', role: 'member' },
        {
          ...baseRow,
          id: 'p1',
          name: '项目一',
          updatedAt: new Date('2026-12-20T00:00:00.000Z'),
        },
      ],
      total: 3,
    })
    const query: ProjectListQuery = {
      page: 2,
      pageSize: 2,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }

    const result = await service.list('u2', query)

    expect(listVisibleToUserMock).toHaveBeenCalledWith('u2', query)
    expect(result).toEqual({
      items: [
        {
          id: 'p2',
          ownerId: 'u1',
          name: '项目二',
          description: null,
          orgId: null,
          status: 'active',
          role: 'member',
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-19T10:00:00.000Z',
        },
        {
          id: 'p1',
          ownerId: 'u1',
          name: '项目一',
          description: null,
          orgId: null,
          status: 'active',
          role: 'owner',
          createdAt: '2026-12-19T10:00:00.000Z',
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
      total: 3,
      page: 2,
      pageSize: 2,
    })
  })

  it('按组织筛选时先校验组织成员，个人筛选不触碰组织服务', async () => {
    listVisibleToUserMock.mockResolvedValue({ items: [], total: 0 })
    const baseQuery = {
      page: 1,
      pageSize: 20,
      sortBy: 'createdAt' as const,
      sortOrder: 'desc' as const,
    }

    await service.list('u1', { ...baseQuery, orgId: 'o1' })
    expect(assertMemberMock).toHaveBeenCalledWith('o1', 'u1')

    assertMemberMock.mockClear()
    await service.list('u1', { ...baseQuery, orgId: 'personal' })
    await service.list('u1', baseQuery)
    expect(assertMemberMock).not.toHaveBeenCalled()

    assertMemberMock.mockRejectedValue(
      new BusinessException(ErrorCode.OrganizationNotFound, MessageKey.OrganizationNotFound),
    )
    listVisibleToUserMock.mockClear()
    await expect(service.list('u1', { ...baseQuery, orgId: 'o1' })).rejects.toMatchObject({
      code: ErrorCode.OrganizationNotFound,
    })
    expect(listVisibleToUserMock).not.toHaveBeenCalled()
  })
})

describe('ProjectService.get', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
  })

  it('查询可见项目返回完整 DTO', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)

    await expect(service.get('u1', 'p1')).resolves.toEqual({
      id: 'p1',
      ownerId: 'u1',
      name: '协作项目',
      description: null,
      orgId: null,
      status: 'active',
      role: 'owner',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
    })
    expect(findVisibleByIdMock).toHaveBeenCalledWith('p1', 'u1')
  })

  it('项目不存在或当前用户不是成员时抛出 404 ProjectNotFound', async () => {
    findVisibleByIdMock.mockResolvedValue(null)

    await expect(service.get('u2', 'missing')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findVisibleByIdMock).toHaveBeenCalledWith('missing', 'u2')
  })
})

describe('ProjectService.update', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
    updateByIdMock.mockReset()
  })

  it('owner 更新项目，仅传出现字段并返回更新后的 DTO', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    updateByIdMock.mockImplementation(async (_id: string, patch: UpdateProjectRecord) => ({
      ...baseRow,
      ...patch,
      role: undefined,
      updatedAt: new Date('2026-12-19T11:30:00.000Z'),
    }))

    const dto = await service.update('u1', 'p1', {
      name: '新名称',
      description: null,
      status: 'archived',
    })

    expect(updateByIdMock).toHaveBeenCalledWith('p1', {
      name: '新名称',
      description: null,
      status: 'archived',
    })
    expect(dto).toMatchObject({
      id: 'p1',
      name: '新名称',
      description: null,
      status: 'archived',
      role: 'owner',
      updatedAt: '2026-12-19T11:30:00.000Z',
    })
  })

  it('非成员（项目不可见）抛出 404 且不调用更新', async () => {
    findVisibleByIdMock.mockResolvedValue(null)

    await expect(service.update('u2', 'p1', { name: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateByIdMock).not.toHaveBeenCalled()
  })

  it('普通成员修改项目抛出 403 Forbidden 且不调用更新', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, role: 'member' })

    await expect(service.update('u2', 'p1', { name: 'hack' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(updateByIdMock).not.toHaveBeenCalled()
  })

  it('更新时项目已不存在抛出 404', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    updateByIdMock.mockResolvedValue(null)

    await expect(service.update('u1', 'p1', { name: '新名称' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })
})

describe('ProjectService.remove', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
    deleteByIdMock.mockReset()
  })

  it('owner 删除项目成功', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    deleteByIdMock.mockResolvedValue(true)

    await expect(service.remove('u1', 'p1')).resolves.toBeUndefined()
    expect(deleteByIdMock).toHaveBeenCalledWith('p1')
  })

  it('remove 删除项目成功后失效删除前全部成员', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    listUserIdsByProjectMock.mockResolvedValue(['u1', 'u2'])
    deleteByIdMock.mockResolvedValue(true)

    await service.remove('u1', 'p1')

    expect(listUserIdsByProjectMock).toHaveBeenCalledWith('p1')
    const [listOrder] = listUserIdsByProjectMock.mock.invocationCallOrder
    const [deleteOrder] = deleteByIdMock.mock.invocationCallOrder
    expect(listOrder).toBeDefined()
    expect(deleteOrder).toBeDefined()
    expect(listOrder ?? 0).toBeLessThan(deleteOrder ?? 0)
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    const ids = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect(new Set(ids)).toEqual(new Set(['u1', 'u2']))
    // 项目/成员变更同步失效仪表盘短缓存
    expect(new Set(dashboardInvalidateUsersMock.mock.calls[0]?.[0] as string[])).toEqual(
      new Set(['u1', 'u2']),
    )
  })

  it('非成员删除项目抛出 404 且不调用删除', async () => {
    findVisibleByIdMock.mockResolvedValue(null)

    await expect(service.remove('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('普通成员删除项目抛出 403 且不调用删除', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, role: 'member' })

    await expect(service.remove('u2', 'p1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(deleteByIdMock).not.toHaveBeenCalled()
  })

  it('删除时项目已不存在抛出 404', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    deleteByIdMock.mockResolvedValue(false)

    await expect(service.remove('u1', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
  })
})

describe('ProjectService.listMembers', () => {
  beforeEach(() => {
    findAccessibleRoleMock.mockReset()
    listByProjectMock.mockReset()
  })

  it('成员查询项目成员并返回 joinedAt 为 ISO 的 DTO 数组', async () => {
    findAccessibleRoleMock.mockResolvedValue({ role: 'member', orgId: null })
    listByProjectMock.mockResolvedValue([
      {
        ...memberRow,
        userId: 'u1',
        email: 'u1@example.com',
        name: 'User 1',
        image: 'avatars/u1/a.webp',
        role: 'owner',
        joinedAt: new Date('2026-12-19T10:00:00.000Z'),
      },
      memberRow,
    ])

    const result = await service.listMembers('u1', 'p1')

    expect(findAccessibleRoleMock).toHaveBeenCalledWith('p1', 'u1', undefined)
    expect(listByProjectMock).toHaveBeenCalledWith('p1')
    expect(result).toEqual([
      {
        projectId: 'p1',
        userId: 'u1',
        email: 'u1@example.com',
        name: 'User 1',
        imageUrl: 'http://media.test/avatars/u1/a.webp',
        role: 'owner',
        joinedAt: '2026-12-19T10:00:00.000Z',
      },
      {
        projectId: 'p1',
        userId: 'u2',
        email: 'u2@example.com',
        name: 'User 2',
        imageUrl: null,
        role: 'member',
        joinedAt: '2026-12-19T11:00:00.000Z',
      },
    ])
  })

  it('非成员查询成员列表抛出 404 且不查询成员', async () => {
    findAccessibleRoleMock.mockResolvedValue(null)

    await expect(service.listMembers('u3', 'p1')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listByProjectMock).not.toHaveBeenCalled()
  })
})

describe('ProjectService.addMember', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
    findUserByEmailMock.mockReset()
    addMemberMock.mockReset()
  })

  it('owner 按邮箱添加已存在用户为成员', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findUserByEmailMock.mockResolvedValue({
      id: 'u2',
      name: 'User 2',
      email: 'u2@example.com',
      image: 'avatars/u2/b.webp',
    })
    addMemberMock.mockResolvedValue({
      projectId: 'p1',
      userId: 'u2',
      role: 'member',
      joinedAt: new Date('2026-12-19T11:00:00.000Z'),
    })

    const dto = await service.addMember('u1', 'p1', { email: 'u2@example.com' })

    expect(findVisibleByIdMock).toHaveBeenCalledWith('p1', 'u1')
    expect(findUserByEmailMock).toHaveBeenCalledWith('u2@example.com', tx)
    expect(addMemberMock).toHaveBeenCalledWith('p1', 'u2', tx)
    expect(dto).toEqual({
      projectId: 'p1',
      userId: 'u2',
      email: 'u2@example.com',
      name: 'User 2',
      imageUrl: 'http://media.test/avatars/u2/b.webp',
      role: 'member',
      joinedAt: '2026-12-19T11:00:00.000Z',
    })
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientId: 'u2',
        type: 'project_member_added',
        taskId: null,
        data: { projectTitle: '协作项目', actorId: 'u1' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('非 owner 成员添加成员抛出 403 且不查询用户', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, role: 'member' })

    await expect(service.addMember('u2', 'p1', { email: 'u3@example.com' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findUserByEmailMock).not.toHaveBeenCalled()
    expect(addMemberMock).not.toHaveBeenCalled()
  })

  it('非成员添加成员抛出 404', async () => {
    findVisibleByIdMock.mockResolvedValue(null)

    await expect(service.addMember('u3', 'p1', { email: 'u2@example.com' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findUserByEmailMock).not.toHaveBeenCalled()
  })

  it('目标邮箱用户不存在抛出 404 ProjectUserNotFound', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findUserByEmailMock.mockResolvedValue(null)

    await expect(
      service.addMember('u1', 'p1', { email: 'missing@example.com' }),
    ).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectUserNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(addMemberMock).not.toHaveBeenCalled()
  })

  it('重复添加成员抛出 409 ProjectMemberExists', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findUserByEmailMock.mockResolvedValue({
      id: 'u2',
      name: 'User 2',
      email: 'u2@example.com',
    })
    addMemberMock.mockResolvedValue(null)

    await expect(service.addMember('u1', 'p1', { email: 'u2@example.com' })).rejects.toMatchObject({
      code: ErrorCode.ProjectMemberExists,
      messageKey: MessageKey.ProjectMemberExists,
      status: HttpStatus.CONFLICT,
    })
  })

  it('addMember 成功后递增新成员版本', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findUserByEmailMock.mockResolvedValue({
      id: 'u2',
      name: 'User 2',
      email: 'u2@example.com',
    })
    addMemberMock.mockResolvedValue({
      projectId: 'p1',
      userId: 'u2',
      role: 'member',
      joinedAt: new Date('2026-12-19T11:00:00.000Z'),
    })

    await service.addMember('u1', 'p1', { email: 'u2@example.com' })

    expect(invalidateUsersMock).toHaveBeenCalledWith(['u2'])
  })

  it('组织项目添加成员要求目标为组织成员', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, orgId: 'o1' })
    findUserByEmailMock.mockResolvedValue({
      id: 'u2',
      name: 'User 2',
      email: 'u2@example.com',
      image: null,
    })
    isMemberMock.mockResolvedValue(false)

    await expect(service.addMember('u1', 'p1', { email: 'u2@example.com' })).rejects.toMatchObject({
      code: ErrorCode.ProjectMemberMustBeOrgMember,
      messageKey: MessageKey.ProjectMemberMustBeOrgMember,
      status: HttpStatus.BAD_REQUEST,
    })
    expect(isMemberMock).toHaveBeenCalledWith('o1', 'u2', tx)
    expect(addMemberMock).not.toHaveBeenCalled()
  })
})

describe('ProjectService.removeMember', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
    findByIdForUpdateMock.mockReset()
    findMemberRoleMock.mockReset()
    removeMemberMock.mockReset()
    findByIdForUpdateMock.mockResolvedValue(baseRow)
    findMemberRoleMock.mockResolvedValue('owner')
  })

  it('owner 移除普通成员成功：锁定项目行并在锁内校验后删除', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    removeMemberMock.mockResolvedValue(true)

    await expect(service.removeMember('u1', 'p1', 'u2')).resolves.toBeUndefined()
    expect(findByIdForUpdateMock).toHaveBeenCalledWith('p1', tx)
    expect(findMemberRoleMock).toHaveBeenCalledWith('p1', 'u1', tx)
    expect(removeMemberMock).toHaveBeenCalledWith('p1', 'u2', tx)
    expect(findByIdForUpdateMock.mock.invocationCallOrder[0]).toBeLessThan(
      removeMemberMock.mock.invocationCallOrder[0] ?? 0,
    )
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientId: 'u2',
        type: 'project_member_removed',
        data: { projectTitle: '协作项目', actorId: 'u1' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('目标为项目 owner 时抛出 409 ProjectOwnerCannotBeRemoved', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)

    await expect(service.removeMember('u1', 'p1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.ProjectOwnerCannotBeRemoved,
      messageKey: MessageKey.ProjectOwnerCannotBeRemoved,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberMock).not.toHaveBeenCalled()
  })

  it('锁内目标已是项目 owner 时抛出 409 且不删除成员', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findByIdForUpdateMock.mockResolvedValue({ ...baseRow, ownerId: 'u2' })

    await expect(service.removeMember('u1', 'p1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.ProjectOwnerCannotBeRemoved,
      messageKey: MessageKey.ProjectOwnerCannotBeRemoved,
      status: HttpStatus.CONFLICT,
    })
    expect(removeMemberMock).not.toHaveBeenCalled()
  })

  it('锁内调用者已被并发降级时抛出 403 且不删除成员', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findMemberRoleMock.mockResolvedValue('member')

    await expect(service.removeMember('u1', 'p1', 'u2')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findByIdForUpdateMock).toHaveBeenCalledWith('p1', tx)
    expect(removeMemberMock).not.toHaveBeenCalled()
    expect(invalidateUsersMock).not.toHaveBeenCalled()
  })

  it('目标非项目成员时抛出 404 ProjectMemberNotFound', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    removeMemberMock.mockResolvedValue(false)

    await expect(service.removeMember('u1', 'p1', 'u9')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(removeMemberMock).toHaveBeenCalledWith('p1', 'u9', tx)
  })

  it('非 owner 成员移除成员抛出 403 且不调用删除', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, role: 'member' })

    await expect(service.removeMember('u2', 'p1', 'u1')).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findByIdForUpdateMock).not.toHaveBeenCalled()
    expect(removeMemberMock).not.toHaveBeenCalled()
  })

  it('removeMember 成功后递增被移除用户与剩余成员版本', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    removeMemberMock.mockResolvedValue(true)
    listUserIdsByProjectMock.mockResolvedValue(['u1'])

    await service.removeMember('u1', 'p1', 'u2')

    expect(listUserIdsByProjectMock).toHaveBeenCalledWith('p1')
    expect(invalidateUsersMock).toHaveBeenCalledTimes(1)
    const ids = invalidateUsersMock.mock.calls[0]?.[0] as string[]
    expect(new Set(ids)).toEqual(new Set(['u1', 'u2']))
    // 项目/成员变更同步失效仪表盘短缓存
    expect(new Set(dashboardInvalidateUsersMock.mock.calls[0]?.[0] as string[])).toEqual(
      new Set(['u1', 'u2']),
    )
  })

  it('removeMember 失败（非成员）时不失效缓存', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    removeMemberMock.mockResolvedValue(false)

    await expect(service.removeMember('u1', 'p1', 'u9')).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(invalidateUsersMock).not.toHaveBeenCalled()
  })

  it('缓存失效抛错不影响 addMember / removeMember 成功', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findUserByEmailMock.mockResolvedValue({
      id: 'u2',
      name: 'User 2',
      email: 'u2@example.com',
    })
    addMemberMock.mockResolvedValue({
      projectId: 'p1',
      userId: 'u2',
      role: 'member',
      joinedAt: new Date('2026-12-19T11:00:00.000Z'),
    })
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.addMember('u1', 'p1', { email: 'u2@example.com' })).resolves.toMatchObject(
      { userId: 'u2' },
    )

    removeMemberMock.mockResolvedValue(true)
    invalidateUsersMock.mockRejectedValueOnce(new Error('redis down'))

    await expect(service.removeMember('u1', 'p1', 'u2')).resolves.toBeUndefined()
  })
})

describe('ProjectService.listMemberIds', () => {
  it('委托仓储返回成员用户 ID 列表', async () => {
    listUserIdsByProjectMock.mockResolvedValue(['u1', 'u2'])

    await expect(service.listMemberIds('p1')).resolves.toEqual(['u1', 'u2'])
    expect(listUserIdsByProjectMock).toHaveBeenCalledWith('p1')
  })
})

describe('ProjectService.listActivities', () => {
  beforeEach(() => {
    findAccessibleRoleMock.mockReset()
    listActivitiesByProjectMock.mockReset()
  })

  it('非成员查询项目活动抛出 404 且不查询活动', async () => {
    findAccessibleRoleMock.mockResolvedValue(null)

    await expect(service.listActivities('u2', 'p1', { pageSize: 20 })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(listActivitiesByProjectMock).not.toHaveBeenCalled()
  })

  it('成员查询项目活动返回分页活动 DTO', async () => {
    findAccessibleRoleMock.mockResolvedValue({ role: 'member', orgId: null })
    const activityRow: ActivityWithActorRow = {
      id: 'a1',
      projectId: 'p1',
      taskId: 't1',
      actorId: 'u1',
      actorName: 'User 1',
      type: 'comment_created',
      data: { taskId: 't1', title: '任务', commentId: 'c1' },
      createdAt: new Date('2026-12-19T12:00:00.000Z'),
    }
    listActivitiesByProjectMock.mockResolvedValue({ items: [activityRow], hasMore: false })
    const query = { pageSize: 20 }

    const result = await service.listActivities('u1', 'p1', query)

    expect(findAccessibleRoleMock).toHaveBeenCalledWith('p1', 'u1', undefined)
    expect(listActivitiesByProjectMock).toHaveBeenCalledWith('p1', { cursor: null, limit: 20 })
    expect(result).toEqual({
      items: [
        {
          id: 'a1',
          projectId: 'p1',
          taskId: 't1',
          actorId: 'u1',
          actorName: 'User 1',
          type: 'comment_created',
          data: activityRow.data,
          createdAt: '2026-12-19T12:00:00.000Z',
        },
      ],
      nextCursor: null,
    })
  })
})

describe('ProjectService.transferOwnership', () => {
  beforeEach(() => {
    findVisibleByIdMock.mockReset()
    findByIdForUpdateMock.mockReset()
    findMemberRoleMock.mockReset()
    updateOwnerIdMock.mockReset()
    transferOwnershipMock.mockReset()
    findByIdForUpdateMock.mockResolvedValue(baseRow)
    findMemberRoleMock.mockImplementation(async (_projectId: string, memberId: string) =>
      memberId === 'u1' ? 'owner' : 'member',
    )
  })

  it('非 owner 转让抛出 403 Forbidden 且不查询目标成员', async () => {
    findVisibleByIdMock.mockResolvedValue({ ...baseRow, role: 'member' })

    await expect(service.transferOwnership('u2', 'p1', { userId: 'u1' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findByIdForUpdateMock).not.toHaveBeenCalled()
    expect(findMemberRoleMock).not.toHaveBeenCalled()
  })

  it('目标非项目成员抛出 404 ProjectMemberNotFound 且不更新归属', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findMemberRoleMock.mockImplementation(async (_projectId: string, memberId: string) =>
      memberId === 'u1' ? 'owner' : null,
    )

    await expect(service.transferOwnership('u1', 'p1', { userId: 'u9' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectMemberNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findByIdForUpdateMock).toHaveBeenCalledWith('p1', tx)
    expect(findMemberRoleMock).toHaveBeenCalledWith('p1', 'u1', tx)
    expect(findMemberRoleMock).toHaveBeenCalledWith('p1', 'u9', tx)
    expect(updateOwnerIdMock).not.toHaveBeenCalled()
    expect(transferOwnershipMock).not.toHaveBeenCalled()
  })

  it('转让给当前 owner 本人幂等返回当前项目', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)

    const dto = await service.transferOwnership('u1', 'p1', { userId: 'u1' })

    expect(dto).toMatchObject({ id: 'p1', ownerId: 'u1', role: 'owner', orgId: null })
    expect(findByIdForUpdateMock).not.toHaveBeenCalled()
    expect(findMemberRoleMock).not.toHaveBeenCalled()
    expect(updateOwnerIdMock).not.toHaveBeenCalled()
    expect(transferOwnershipMock).not.toHaveBeenCalled()
  })

  it('转让成功时锁定项目行并按旧 owner 条件更新归属，再交换成员角色', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    updateOwnerIdMock.mockResolvedValue({ ...baseRow, ownerId: 'u2' })

    const dto = await service.transferOwnership('u1', 'p1', { userId: 'u2' })

    expect(findByIdForUpdateMock).toHaveBeenCalledWith('p1', tx)
    expect(findMemberRoleMock).toHaveBeenCalledWith('p1', 'u1', tx)
    expect(findMemberRoleMock).toHaveBeenCalledWith('p1', 'u2', tx)
    expect(updateOwnerIdMock).toHaveBeenCalledWith('p1', 'u2', 'u1', tx)
    expect(transferOwnershipMock).toHaveBeenCalledWith('p1', 'u1', 'u2', tx)
    expect(findByIdForUpdateMock.mock.invocationCallOrder[0]).toBeLessThan(
      updateOwnerIdMock.mock.invocationCallOrder[0] ?? 0,
    )
    expect(updateOwnerIdMock.mock.invocationCallOrder[0]).toBeLessThan(
      transferOwnershipMock.mock.invocationCallOrder[0] ?? 0,
    )
    expect(dto).toMatchObject({ id: 'p1', ownerId: 'u2', role: 'member', orgId: null })
    expect(ownershipOutbox.stage).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        recipientId: 'u2',
        type: 'project_ownership_transferred',
        data: { projectTitle: '协作项目', actorId: 'u1' },
      }),
    )
    expect(ownershipOutbox.publish).toHaveBeenCalledWith(['outbox-1'])
  })

  it('锁内重新校验调用者仍是 owner，已被并发降级时抛出 403 且不更新归属', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findMemberRoleMock.mockResolvedValue('member')

    await expect(service.transferOwnership('u1', 'p1', { userId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.Forbidden,
      messageKey: MessageKey.Forbidden,
      status: HttpStatus.FORBIDDEN,
    })
    expect(findByIdForUpdateMock).toHaveBeenCalledWith('p1', tx)
    expect(updateOwnerIdMock).not.toHaveBeenCalled()
    expect(transferOwnershipMock).not.toHaveBeenCalled()
  })

  it('条件更新未命中（归属已被并发修改）时抛出 404 且不交换成员角色', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    updateOwnerIdMock.mockResolvedValue(null)

    await expect(service.transferOwnership('u1', 'p1', { userId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(updateOwnerIdMock).toHaveBeenCalledWith('p1', 'u2', 'u1', tx)
    expect(transferOwnershipMock).not.toHaveBeenCalled()
  })

  it('锁定时项目已不存在抛出 404 且不更新归属', async () => {
    findVisibleByIdMock.mockResolvedValue(baseRow)
    findByIdForUpdateMock.mockResolvedValue(null)

    await expect(service.transferOwnership('u1', 'p1', { userId: 'u2' })).rejects.toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.ProjectNotFound,
      status: HttpStatus.NOT_FOUND,
    })
    expect(findMemberRoleMock).not.toHaveBeenCalled()
    expect(updateOwnerIdMock).not.toHaveBeenCalled()
    expect(transferOwnershipMock).not.toHaveBeenCalled()
  })
})

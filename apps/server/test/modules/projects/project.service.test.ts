import { HttpStatus } from '@nestjs/common'
import { type CreateProjectInput, ErrorCode, MessageKey, type ProjectListQuery } from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  CreateProjectRecord,
  ProjectRepository,
  ProjectWithRoleRow,
  UpdateProjectRecord,
} from '../../../src/modules/projects/project.repository.js'
import { ProjectService } from '../../../src/modules/projects/project.service.js'

const {
  createWithOwnerMock,
  listVisibleToUserMock,
  findVisibleByIdMock,
  findRoleMock,
  updateByIdMock,
  deleteByIdMock,
} = vi.hoisted(() => ({
  createWithOwnerMock: vi.fn(),
  listVisibleToUserMock: vi.fn(),
  findVisibleByIdMock: vi.fn(),
  findRoleMock: vi.fn(),
  updateByIdMock: vi.fn(),
  deleteByIdMock: vi.fn(),
}))

const repository = {
  createWithOwner: createWithOwnerMock,
  listVisibleToUser: listVisibleToUserMock,
  findVisibleById: findVisibleByIdMock,
  findRole: findRoleMock,
  updateById: updateByIdMock,
  deleteById: deleteByIdMock,
} as unknown as ProjectRepository
const service = new ProjectService(repository)

const baseRow: ProjectWithRoleRow = {
  id: 'p1',
  ownerId: 'u1',
  name: '协作项目',
  description: null,
  status: 'active',
  role: 'owner',
  createdAt: new Date('2026-12-19T10:00:00.000Z'),
  updatedAt: new Date('2026-12-19T10:00:00.000Z'),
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
    }

    const dto = await service.create('u1', input)

    expect(createWithOwnerMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'u1',
        name: '项目',
        description: null,
        status: 'active',
      }),
    )
    const record = createWithOwnerMock.mock.calls[0]?.[0] as CreateProjectRecord
    expect(record.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(dto).toEqual({
      id: record.id,
      ownerId: 'u1',
      name: '项目',
      description: null,
      status: 'active',
      role: 'owner',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
    })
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

import type { ProjectDto } from '@repo/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addProjectMember,
  createProject,
  getProject,
  listProjectMembers,
  listProjects,
  removeProject,
  removeProjectMember,
  toProjectListSearchParams,
  transferProjectOwnership,
  updateProject,
} from '@/features/projects/project-api'

const envelope = (data: unknown) =>
  new Response(
    JSON.stringify({ code: 'SUCCESS', messageKey: 'common.ok', message: 'ok', data, timestamp: 1 }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  )

function readRequest(call: unknown[] | undefined): Request {
  if (!call) throw new Error('fetch 未被调用')
  const [input, init] = call as [RequestInfo | URL, RequestInit | undefined]
  return input instanceof Request ? input : new Request(String(input), init)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const project: ProjectDto = {
  id: 'p1',
  name: '项目一',
  description: null,
  status: 'active',
  ownerId: 'u1',
  orgId: null,
  role: 'owner',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}

describe('toProjectListSearchParams', () => {
  it('输出已提供的筛选与排序参数，省略 status 时不包含 status', () => {
    const full = toProjectListSearchParams({
      page: 2,
      pageSize: 5,
      status: 'archived',
      sortBy: 'updatedAt',
      sortOrder: 'asc',
    })
    expect(full.get('page')).toBe('2')
    expect(full.get('pageSize')).toBe('5')
    expect(full.get('status')).toBe('archived')
    expect(full.get('sortBy')).toBe('updatedAt')
    expect(full.get('sortOrder')).toBe('asc')

    const withoutStatus = toProjectListSearchParams({
      page: 1,
      pageSize: 5,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(withoutStatus.get('status')).toBeNull()
  })

  it('orgId 存在时输出 orgId 参数，未设置时不包含该参数', () => {
    const withOrg = toProjectListSearchParams({
      page: 1,
      pageSize: 5,
      orgId: 'office',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(withOrg.get('orgId')).toBe('office')

    const withPersonal = toProjectListSearchParams({
      page: 1,
      pageSize: 5,
      orgId: 'personal',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(withPersonal.get('orgId')).toBe('personal')

    const withoutOrg = toProjectListSearchParams({
      page: 1,
      pageSize: 5,
      orgId: undefined,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(withoutOrg.has('orgId')).toBe(false)
  })
})

describe('listProjects', () => {
  it('调用 GET /api/projects 并返回分页数据', async () => {
    const data = { items: [project], total: 1, page: 1, pageSize: 5 }
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(data))
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      listProjects({ page: 1, pageSize: 5, sortBy: 'createdAt', sortOrder: 'desc' }),
    ).resolves.toEqual(data)

    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toBe(
      'http://localhost:3000/api/projects?page=1&pageSize=5&sortBy=createdAt&sortOrder=desc',
    )
  })
})

describe('createProject / updateProject', () => {
  it('发送正确的方法、路径与 JSON 体', async () => {
    let createBody: unknown
    const createMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      createBody = await request.json()
      return envelope(project)
    })
    vi.stubGlobal('fetch', createMock)
    await expect(
      createProject({ name: '项目一', description: null, status: 'active' }, 'project-key-1'),
    ).resolves.toEqual(project)
    const createRequest = readRequest(createMock.mock.calls[0])
    expect(createRequest.method).toBe('POST')
    expect(createRequest.url).toBe('http://localhost:3000/api/projects')
    expect(createRequest.headers.get('Idempotency-Key')).toBe('project-key-1')
    expect(createBody).toEqual({
      name: '项目一',
      description: null,
      status: 'active',
    })

    let updateBody: unknown
    const updateMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      updateBody = await request.json()
      return envelope({ ...project, name: 'x' })
    })
    vi.stubGlobal('fetch', updateMock)
    await expect(updateProject('p1', { name: 'x' })).resolves.toMatchObject({ name: 'x' })
    const updateRequest = readRequest(updateMock.mock.calls[0])
    expect(updateRequest.method).toBe('PATCH')
    expect(updateRequest.url).toBe('http://localhost:3000/api/projects/p1')
    expect(updateBody).toEqual({ name: 'x' })
  })
})

describe('getProject / removeProject', () => {
  it('请求正确路径与方法', async () => {
    const getMock = vi.fn().mockResolvedValueOnce(envelope(project))
    vi.stubGlobal('fetch', getMock)
    await expect(getProject('p1')).resolves.toEqual(project)
    const getRequest = readRequest(getMock.mock.calls[0])
    expect(getRequest.method).toBe('GET')
    expect(getRequest.url).toBe('http://localhost:3000/api/projects/p1')

    const deleteMock = vi.fn().mockResolvedValueOnce(envelope(null))
    vi.stubGlobal('fetch', deleteMock)
    await expect(removeProject('p1')).resolves.toBeUndefined()
    const deleteRequest = readRequest(deleteMock.mock.calls[0])
    expect(deleteRequest.method).toBe('DELETE')
    expect(deleteRequest.url).toBe('http://localhost:3000/api/projects/p1')
  })
})

describe('成员接口', () => {
  const member = {
    projectId: 'p1',
    userId: 'u2',
    email: 'u2@example.com',
    name: 'User 2',
    role: 'member' as const,
    joinedAt: '2026-12-19T10:00:00.000Z',
  }

  it('listProjectMembers 请求 GET /api/projects/:id/members', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope([member]))
    vi.stubGlobal('fetch', fetchMock)

    await expect(listProjectMembers('p1')).resolves.toEqual([member])
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('GET')
    expect(request.url).toBe('http://localhost:3000/api/projects/p1/members')
  })

  it('addProjectMember 请求 POST /api/projects/:id/members 并发送 JSON', async () => {
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope(member)
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(addProjectMember('p1', { email: 'u2@example.com' })).resolves.toEqual(member)
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('POST')
    expect(request.url).toBe('http://localhost:3000/api/projects/p1/members')
    expect(body).toEqual({ email: 'u2@example.com' })
  })

  it('removeProjectMember 请求 DELETE /api/projects/:id/members/:userId', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(envelope(null))
    vi.stubGlobal('fetch', fetchMock)

    await expect(removeProjectMember('p1', 'u2')).resolves.toBeUndefined()
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('DELETE')
    expect(request.url).toBe('http://localhost:3000/api/projects/p1/members/u2')
  })
})

describe('transferProjectOwnership', () => {
  it('请求 POST /api/projects/:id/transfer-ownership 并发送 userId', async () => {
    let body: unknown
    const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const request = input instanceof Request ? input : new Request(String(input))
      body = await request.json()
      return envelope({ ...project, ownerId: 'u2' })
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(transferProjectOwnership('p1', { userId: 'u2' })).resolves.toMatchObject({
      ownerId: 'u2',
    })
    const request = readRequest(fetchMock.mock.calls[0])
    expect(request.method).toBe('POST')
    expect(request.url).toBe('http://localhost:3000/api/projects/p1/transfer-ownership')
    expect(body).toEqual({ userId: 'u2' })
  })
})

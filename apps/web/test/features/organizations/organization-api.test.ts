import type {
  OrganizationDto,
  OrganizationInvitationDto,
  OrganizationInvitationPreviewDto,
  OrganizationMemberDto,
} from '@repo/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptOrganizationInvitation,
  createOrganization,
  createOrganizationInvitation,
  getOrganization,
  leaveOrganization,
  listOrganizationInvitations,
  listOrganizationMembers,
  listOrganizations,
  previewOrganizationInvitation,
  removeOrganization,
  removeOrganizationMember,
  revokeOrganizationInvitation,
  transferOrganizationOwnership,
  updateOrganization,
} from '@/features/organizations/organization-api'

const requestMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api-client', () => ({
  request: requestMock,
}))

const organization: OrganizationDto = {
  id: 'o1',
  name: '徒步群',
  description: null,
  role: 'owner',
  createdAt: '2027-01-02T10:00:00.000Z',
  updatedAt: '2027-01-02T10:00:00.000Z',
}

const member: OrganizationMemberDto = {
  orgId: 'o1',
  userId: 'u2',
  email: 'u2@example.com',
  name: 'User 2',
  imageUrl: null,
  role: 'member',
  joinedAt: '2027-01-02T10:00:00.000Z',
}

const invitation: OrganizationInvitationDto = {
  id: 'i1',
  orgId: 'o1',
  token: 'tok',
  status: 'pending',
  expiresAt: '2027-01-09T10:00:00.000Z',
  createdAt: '2027-01-02T10:00:00.000Z',
  inviterId: 'u1',
  inviterName: '张三',
}

const preview: OrganizationInvitationPreviewDto = {
  organizationId: 'o1',
  organizationName: '徒步群',
  inviterName: '张三',
  status: 'pending',
  expiresAt: '2027-01-09T10:00:00.000Z',
}

beforeEach(() => {
  requestMock.mockReset()
})

describe('组织 CRUD', () => {
  it('listOrganizations 请求 GET organizations', async () => {
    requestMock.mockResolvedValueOnce([organization])
    await expect(listOrganizations()).resolves.toEqual([organization])
    expect(requestMock.mock.calls[0]).toEqual(['organizations'])
  })

  it('getOrganization 请求 GET organizations/:id 并编码 id', async () => {
    requestMock.mockResolvedValueOnce(organization)
    await expect(getOrganization('o/1')).resolves.toEqual(organization)
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o%2F1'])
  })

  it('createOrganization 请求 POST organizations 并发送 JSON', async () => {
    const input = { name: '徒步群', description: null }
    requestMock.mockResolvedValueOnce(organization)
    await expect(createOrganization(input)).resolves.toEqual(organization)
    expect(requestMock.mock.calls[0]).toEqual(['organizations', { method: 'POST', json: input }])
  })

  it('updateOrganization 请求 PATCH organizations/:id 并发送 JSON', async () => {
    const input = { name: '新名' }
    requestMock.mockResolvedValueOnce({ ...organization, name: '新名' })
    await expect(updateOrganization('o1', input)).resolves.toMatchObject({ name: '新名' })
    expect(requestMock.mock.calls[0]).toEqual([
      'organizations/o1',
      { method: 'PATCH', json: input },
    ])
  })

  it('removeOrganization 请求 DELETE organizations/:id 并返回 undefined', async () => {
    requestMock.mockResolvedValueOnce(null)
    await expect(removeOrganization('o1')).resolves.toBeUndefined()
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o1', { method: 'DELETE' }])
  })
})

describe('组织成员接口', () => {
  it('listOrganizationMembers 请求 GET organizations/:id/members', async () => {
    requestMock.mockResolvedValueOnce([member])
    await expect(listOrganizationMembers('o1')).resolves.toEqual([member])
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o1/members'])
  })

  it('removeOrganizationMember 请求 DELETE organizations/:id/members/:userId', async () => {
    requestMock.mockResolvedValueOnce(null)
    await expect(removeOrganizationMember('o1', 'u 2')).resolves.toBeUndefined()
    expect(requestMock.mock.calls[0]).toEqual([
      'organizations/o1/members/u%202',
      { method: 'DELETE' },
    ])
  })

  it('leaveOrganization 请求 POST organizations/:id/leave', async () => {
    requestMock.mockResolvedValueOnce(null)
    await expect(leaveOrganization('o1')).resolves.toBeUndefined()
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o1/leave', { method: 'POST' }])
  })

  it('transferOrganizationOwnership 请求 POST organizations/:id/transfer-ownership', async () => {
    requestMock.mockResolvedValueOnce(organization)
    await expect(transferOrganizationOwnership('o1', { userId: 'u2' })).resolves.toEqual(
      organization,
    )
    expect(requestMock.mock.calls[0]).toEqual([
      'organizations/o1/transfer-ownership',
      { method: 'POST', json: { userId: 'u2' } },
    ])
  })
})

describe('组织邀请接口', () => {
  it('createOrganizationInvitation 请求 POST organizations/:id/invitations 且不发送 body', async () => {
    requestMock.mockResolvedValueOnce(invitation)
    await expect(createOrganizationInvitation('o1')).resolves.toEqual(invitation)
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o1/invitations', { method: 'POST' }])
  })

  it('listOrganizationInvitations 请求 GET organizations/:id/invitations', async () => {
    requestMock.mockResolvedValueOnce([invitation])
    await expect(listOrganizationInvitations('o1')).resolves.toEqual([invitation])
    expect(requestMock.mock.calls[0]).toEqual(['organizations/o1/invitations'])
  })

  it('revokeOrganizationInvitation 请求 DELETE organizations/invitations/:id', async () => {
    requestMock.mockResolvedValueOnce(null)
    await expect(revokeOrganizationInvitation('i1')).resolves.toBeUndefined()
    expect(requestMock.mock.calls[0]).toEqual([
      'organizations/invitations/i1',
      { method: 'DELETE' },
    ])
  })

  it('previewOrganizationInvitation 请求 GET organizations/invitations/:token', async () => {
    requestMock.mockResolvedValueOnce(preview)
    await expect(previewOrganizationInvitation('tok')).resolves.toEqual(preview)
    expect(requestMock.mock.calls[0]).toEqual(['organizations/invitations/tok'])
  })

  it('acceptOrganizationInvitation 请求 POST organizations/invitations/:token/accept', async () => {
    requestMock.mockResolvedValueOnce(organization)
    await expect(acceptOrganizationInvitation('tok')).resolves.toEqual(organization)
    expect(requestMock.mock.calls[0]).toEqual([
      'organizations/invitations/tok/accept',
      { method: 'POST' },
    ])
  })
})

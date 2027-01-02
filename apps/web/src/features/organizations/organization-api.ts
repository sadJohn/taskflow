import type {
  CreateOrganizationInput,
  OrganizationDto,
  OrganizationInvitationDto,
  OrganizationInvitationPreviewDto,
  OrganizationMemberDto,
  TransferOwnershipInput,
  UpdateOrganizationInput,
} from '@repo/shared'
import { request } from '@/lib/api-client'

export function listOrganizations(): Promise<OrganizationDto[]> {
  return request<OrganizationDto[]>('organizations')
}

export function getOrganization(id: string): Promise<OrganizationDto> {
  return request<OrganizationDto>(`organizations/${encodeURIComponent(id)}`)
}

export function createOrganization(input: CreateOrganizationInput): Promise<OrganizationDto> {
  return request<OrganizationDto>('organizations', { method: 'POST', json: input })
}

export function updateOrganization(
  id: string,
  input: UpdateOrganizationInput,
): Promise<OrganizationDto> {
  return request<OrganizationDto>(`organizations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    json: input,
  })
}

export async function removeOrganization(id: string): Promise<void> {
  await request<null>(`organizations/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export function listOrganizationMembers(id: string): Promise<OrganizationMemberDto[]> {
  return request<OrganizationMemberDto[]>(`organizations/${encodeURIComponent(id)}/members`)
}

export async function removeOrganizationMember(id: string, userId: string): Promise<void> {
  await request<null>(
    `organizations/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
}

export async function leaveOrganization(id: string): Promise<void> {
  await request<null>(`organizations/${encodeURIComponent(id)}/leave`, { method: 'POST' })
}

export function transferOrganizationOwnership(
  id: string,
  input: TransferOwnershipInput,
): Promise<OrganizationDto> {
  return request<OrganizationDto>(`organizations/${encodeURIComponent(id)}/transfer-ownership`, {
    method: 'POST',
    json: input,
  })
}

export function createOrganizationInvitation(id: string): Promise<OrganizationInvitationDto> {
  return request<OrganizationInvitationDto>(`organizations/${encodeURIComponent(id)}/invitations`, {
    method: 'POST',
  })
}

export function listOrganizationInvitations(id: string): Promise<OrganizationInvitationDto[]> {
  return request<OrganizationInvitationDto[]>(`organizations/${encodeURIComponent(id)}/invitations`)
}

export async function revokeOrganizationInvitation(invitationId: string): Promise<void> {
  await request<null>(`organizations/invitations/${encodeURIComponent(invitationId)}`, {
    method: 'DELETE',
  })
}

export function previewOrganizationInvitation(
  token: string,
): Promise<OrganizationInvitationPreviewDto> {
  return request<OrganizationInvitationPreviewDto>(
    `organizations/invitations/${encodeURIComponent(token)}`,
  )
}

export function acceptOrganizationInvitation(token: string): Promise<OrganizationDto> {
  return request<OrganizationDto>(`organizations/invitations/${encodeURIComponent(token)}/accept`, {
    method: 'POST',
  })
}

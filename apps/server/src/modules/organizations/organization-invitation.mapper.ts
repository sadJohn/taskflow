import type { OrganizationInvitationDto, OrganizationInvitationStatus } from '@repo/shared'
import type { OrganizationInvitationRow } from './organization-invitation.repository.js'

export function resolveInvitationStatus(
  row: OrganizationInvitationRow,
  now: Date = new Date(),
): OrganizationInvitationStatus {
  if (row.acceptedAt) return 'accepted'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired'
  return 'pending'
}

export function toOrganizationInvitationDto(
  row: OrganizationInvitationRow & { inviterName: string | null },
  now: Date = new Date(),
): OrganizationInvitationDto {
  return {
    id: row.id,
    orgId: row.orgId,
    token: row.token,
    status: resolveInvitationStatus(row, now),
    expiresAt: row.expiresAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    inviterId: row.inviterId,
    inviterName: row.inviterName,
  }
}

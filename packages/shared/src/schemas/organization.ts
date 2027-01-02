import { z } from 'zod'

export const ORGANIZATION_ROLES = ['owner', 'member'] as const
export const organizationRoleSchema = z.enum(ORGANIZATION_ROLES)
export type OrganizationRole = z.infer<typeof organizationRoleSchema>

export const ORGANIZATION_NAME_MAX_LENGTH = 50
export const ORGANIZATION_DESCRIPTION_MAX_LENGTH = 500
export const ORGANIZATION_MAX_OWNED_PER_USER = 10
export const ORGANIZATION_INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const ORGANIZATION_INVITATION_TOKEN_BYTES = 32

export const ORGANIZATION_INVITATION_STATUSES = [
  'pending',
  'accepted',
  'revoked',
  'expired',
] as const
export const organizationInvitationStatusSchema = z.enum(ORGANIZATION_INVITATION_STATUSES)
export type OrganizationInvitationStatus = z.infer<typeof organizationInvitationStatusSchema>

export const organizationSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  role: organizationRoleSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

/** 创建与更新共用的字段规则，避免两处重复维护 */
const organizationInputShape = {
  name: z.string().trim().min(1).max(ORGANIZATION_NAME_MAX_LENGTH),
  description: z.string().max(ORGANIZATION_DESCRIPTION_MAX_LENGTH).nullable().optional(),
} satisfies z.ZodRawShape

export const createOrganizationSchema = z.object(organizationInputShape)

export const updateOrganizationSchema = z
  .object(organizationInputShape)
  .partial()
  .refine((value) => Object.keys(value).length > 0)

export const organizationMemberSchema = z.object({
  orgId: z.string(),
  userId: z.string(),
  email: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  role: organizationRoleSchema,
  joinedAt: z.iso.datetime(),
})

export const organizationInvitationSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  token: z.string(),
  status: organizationInvitationStatusSchema,
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  inviterId: z.string().nullable(),
  inviterName: z.string().nullable(),
})

export const organizationInvitationPreviewSchema = z.object({
  organizationId: z.string(),
  organizationName: z.string(),
  inviterName: z.string().nullable(),
  status: organizationInvitationStatusSchema,
  expiresAt: z.iso.datetime(),
})

export const transferOwnershipSchema = z.object({
  userId: z.string().trim().min(1),
})

export type OrganizationDto = z.infer<typeof organizationSchema>
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>
export type OrganizationMemberDto = z.infer<typeof organizationMemberSchema>
export type OrganizationInvitationDto = z.infer<typeof organizationInvitationSchema>
export type OrganizationInvitationPreviewDto = z.infer<typeof organizationInvitationPreviewSchema>
export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>

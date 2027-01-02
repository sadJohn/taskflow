import { describe, expect, it } from 'vitest'
import { ErrorCode } from '../../src/errors/error-codes.js'
import { MessageKey } from '../../src/errors/message-keys.js'
import {
  createOrganizationSchema,
  ORGANIZATION_INVITATION_TTL_MS,
  ORGANIZATION_MAX_OWNED_PER_USER,
  ORGANIZATION_NAME_MAX_LENGTH,
  organizationInvitationSchema,
  organizationSchema,
  transferOwnershipSchema,
  updateOrganizationSchema,
} from '../../src/schemas/organization.js'

describe('organization schema', () => {
  it('创建时裁剪名称，长度 1-50，描述最多 500 且可空', () => {
    expect(createOrganizationSchema.parse({ name: '  周末徒步  ' })).toEqual({ name: '周末徒步' })
    expect(createOrganizationSchema.parse({ name: 'x', description: null }).description).toBeNull()
    expect(createOrganizationSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(createOrganizationSchema.safeParse({ name: 'a'.repeat(51) }).success).toBe(false)
    expect(
      createOrganizationSchema.safeParse({ name: 'x', description: 'a'.repeat(501) }).success,
    ).toBe(false)
  })

  it('更新要求至少一个字段，转让要求非空 userId', () => {
    expect(updateOrganizationSchema.safeParse({}).success).toBe(false)
    expect(updateOrganizationSchema.parse({ description: null })).toEqual({ description: null })
    expect(transferOwnershipSchema.safeParse({ userId: '  ' }).success).toBe(false)
    expect(transferOwnershipSchema.parse({ userId: 'u2' })).toEqual({ userId: 'u2' })
  })

  it('DTO 约束与常量值固定', () => {
    expect(ORGANIZATION_NAME_MAX_LENGTH).toBe(50)
    expect(ORGANIZATION_MAX_OWNED_PER_USER).toBe(10)
    expect(ORGANIZATION_INVITATION_TTL_MS).toBe(604_800_000)
    expect(
      organizationSchema.safeParse({
        id: 'o1',
        name: '组',
        description: null,
        role: 'admin',
        createdAt: '2027-01-02T00:00:00.000Z',
        updatedAt: '2027-01-02T00:00:00.000Z',
      }).success,
    ).toBe(false)
    expect(
      organizationInvitationSchema.safeParse({
        id: 'i1',
        orgId: 'o1',
        token: 't',
        status: 'expired',
        expiresAt: '2027-01-09T00:00:00.000Z',
        createdAt: '2027-01-02T00:00:00.000Z',
        inviterId: null,
        inviterName: null,
      }).success,
    ).toBe(true)
  })

  it('错误码与 messageKey 已导出', () => {
    expect(ErrorCode.OrganizationHasProjects).toBe('ORGANIZATION_HAS_PROJECTS')
    expect(ErrorCode.ProjectMemberMustBeOrgMember).toBe('PROJECT_MEMBER_MUST_BE_ORG_MEMBER')
    expect(MessageKey.OrganizationInvitationInvalid).toBe('organization.error.invitation_invalid')
  })
})

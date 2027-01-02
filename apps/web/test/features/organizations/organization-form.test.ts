import type { OrganizationDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  buildInvitationLink,
  emptyOrganizationFormValues,
  organizationFormSchema,
  organizationToFormValues,
  toCreateOrganizationInput,
  toUpdateOrganizationInput,
} from '@/features/organizations/organization-form'

const organization: OrganizationDto = {
  id: 'o1',
  name: '徒步群',
  description: '周末一起爬山',
  role: 'owner',
  createdAt: '2027-01-02T10:00:00.000Z',
  updatedAt: '2027-01-02T10:00:00.000Z',
}

describe('organizationFormSchema', () => {
  it('名称必填且不超过 50，简介不超过 500', () => {
    expect(
      organizationFormSchema.safeParse({ ...emptyOrganizationFormValues, name: '徒步群' }).success,
    ).toBe(true)
    expect(
      organizationFormSchema.safeParse({ ...emptyOrganizationFormValues, name: '   ' }).success,
    ).toBe(false)
    expect(
      organizationFormSchema.safeParse({ ...emptyOrganizationFormValues, name: 'a'.repeat(51) })
        .success,
    ).toBe(false)
    expect(
      organizationFormSchema.safeParse({ ...emptyOrganizationFormValues, name: 'a'.repeat(50) })
        .success,
    ).toBe(true)
    expect(
      organizationFormSchema.safeParse({
        ...emptyOrganizationFormValues,
        name: '徒步群',
        description: 'a'.repeat(500),
      }).success,
    ).toBe(true)
    expect(
      organizationFormSchema.safeParse({
        ...emptyOrganizationFormValues,
        name: '徒步群',
        description: 'a'.repeat(501),
      }).success,
    ).toBe(false)
  })

  it('校验失败时返回 i18n key 作为错误消息', () => {
    const result = organizationFormSchema.safeParse({ name: '   ', description: '' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('organizations.validation.nameRequired')
    }
    const tooLong = organizationFormSchema.safeParse({ name: 'a'.repeat(51), description: '' })
    expect(tooLong.success).toBe(false)
    if (!tooLong.success) {
      expect(tooLong.error.issues[0]?.message).toBe('organizations.validation.nameTooLong')
    }
  })
})

describe('组织表单值与契约转换', () => {
  it('表单裁剪名称、空描述转 null、超长拒绝', () => {
    expect(organizationFormSchema.safeParse({ name: '   ', description: '' }).success).toBe(false)
    expect(
      organizationFormSchema.safeParse({ name: 'a'.repeat(51), description: '' }).success,
    ).toBe(false)
    expect(toCreateOrganizationInput({ name: '  徒步群 ', description: '  ' })).toEqual({
      name: '徒步群',
      description: null,
    })
    expect(toUpdateOrganizationInput({ name: '新名', description: '说明' })).toEqual({
      name: '新名',
      description: '说明',
    })
  })

  it('回填时将 null 简介转为空串', () => {
    expect(organizationToFormValues(organization)).toEqual({
      name: '徒步群',
      description: '周末一起爬山',
    })
    expect(organizationToFormValues({ ...organization, description: null }).description).toBe('')
    expect(toUpdateOrganizationInput({ name: ' 新名 ', description: '   ' })).toEqual({
      name: '新名',
      description: null,
    })
  })
})

describe('buildInvitationLink', () => {
  it('邀请链接拼接', () => {
    expect(buildInvitationLink('https://app.example.com', 'abc_DEF-123')).toBe(
      'https://app.example.com/invite/abc_DEF-123',
    )
  })
})

import type { ProjectDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import {
  emptyProjectFormValues,
  projectFormSchema,
  projectToFormValues,
  toCreateProjectInput,
  toUpdateProjectInput,
} from '@/features/projects/project-form'

const project: ProjectDto = {
  id: 'p1',
  name: '项目一',
  description: '描述',
  status: 'active',
  ownerId: 'u1',
  orgId: null,
  role: 'owner',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-19T10:00:00.000Z',
}

describe('projectFormSchema', () => {
  it('项目名称必填且不超过 100，描述不超过 2000', () => {
    expect(projectFormSchema.safeParse({ ...emptyProjectFormValues, name: '项目' }).success).toBe(
      true,
    )
    expect(projectFormSchema.safeParse({ ...emptyProjectFormValues, name: '  ' }).success).toBe(
      false,
    )
    expect(
      projectFormSchema.safeParse({ ...emptyProjectFormValues, name: 'a'.repeat(101) }).success,
    ).toBe(false)
    expect(
      projectFormSchema.safeParse({
        ...emptyProjectFormValues,
        name: 'x',
        description: 'a'.repeat(2001),
      }).success,
    ).toBe(false)
  })

  it('所属空间默认个人项目，空字符串不合法', () => {
    const { orgId: _orgId, ...withoutOrgId } = emptyProjectFormValues
    const parsed = projectFormSchema.safeParse({ ...withoutOrgId, name: '项目' })
    expect(parsed.success).toBe(true)
    expect(parsed.success ? parsed.data.orgId : null).toBe('personal')
    expect(
      projectFormSchema.safeParse({ ...emptyProjectFormValues, name: '项目', orgId: '' }).success,
    ).toBe(false)
  })
})

describe('项目表单值与契约转换', () => {
  it('空描述转换为 null，表单回填正确', () => {
    expect(
      toCreateProjectInput({ ...emptyProjectFormValues, name: ' 项目 ', description: '   ' }),
    ).toEqual({
      name: '项目',
      description: null,
      status: 'active',
      orgId: null,
    })
    expect(
      toUpdateProjectInput({
        name: '新名',
        description: '说明',
        status: 'archived',
        orgId: 'personal',
      }),
    ).toEqual({
      name: '新名',
      description: '说明',
      status: 'archived',
    })
    expect(projectToFormValues(project)).toEqual({
      name: '项目一',
      description: '描述',
      status: 'active',
      orgId: 'personal',
    })
    expect(projectToFormValues({ ...project, description: null }).description).toBe('')
  })

  it('创建时个人空间映射为 null，组织空间传 orgId；编辑不提交 orgId', () => {
    expect(
      toCreateProjectInput({ ...emptyProjectFormValues, name: ' x ', orgId: 'personal' }),
    ).toEqual({ name: 'x', description: null, status: 'active', orgId: null })
    expect(toCreateProjectInput({ ...emptyProjectFormValues, name: 'x', orgId: 'o1' }).orgId).toBe(
      'o1',
    )
    expect(
      toUpdateProjectInput({ name: '新名', description: '', status: 'active', orgId: 'o1' }),
    ).toEqual({ name: '新名', description: null, status: 'active' })
    expect(projectToFormValues({ ...project, orgId: 'o1' }).orgId).toBe('o1')
    expect(projectToFormValues(project).orgId).toBe('personal')
  })
})

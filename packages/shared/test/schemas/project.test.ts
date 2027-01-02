import { describe, expect, it } from 'vitest'
import {
  addProjectMemberSchema,
  createProjectSchema,
  PERSONAL_ORGANIZATION_FILTER,
  projectListQuerySchema,
  projectMemberSchema,
  projectSchema,
  updateProjectSchema,
} from '../../src/schemas/project.js'

describe('createProjectSchema', () => {
  it('裁剪名称、默认 status=active、orgId 默认 null、description 省略/ null 等价', () => {
    expect(createProjectSchema.parse({ name: '  协作项目  ' })).toEqual({
      name: '协作项目',
      status: 'active',
      orgId: null,
    })
    expect(createProjectSchema.parse({ name: 'x', description: null }).description).toBeNull()
  })

  it('保留非空 orgId，拒绝空字符串 orgId', () => {
    expect(createProjectSchema.parse({ name: 'x', orgId: 'o1' }).orgId).toBe('o1')
    expect(createProjectSchema.parse({ name: 'x', orgId: null }).orgId).toBeNull()
    expect(createProjectSchema.safeParse({ name: 'x', orgId: '' }).success).toBe(false)
  })

  it('拒绝空白/超长名称、超长描述与非法状态', () => {
    expect(createProjectSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(createProjectSchema.safeParse({ name: 'a'.repeat(101) }).success).toBe(false)
    expect(
      createProjectSchema.safeParse({ name: 'x', description: 'a'.repeat(2001) }).success,
    ).toBe(false)
    expect(createProjectSchema.safeParse({ name: 'x', status: 'done' }).success).toBe(false)
  })
})

describe('updateProjectSchema', () => {
  it('要求至少一个字段，允许 description 置 null', () => {
    expect(updateProjectSchema.safeParse({}).success).toBe(false)
    expect(updateProjectSchema.parse({ description: null })).toEqual({ description: null })
  })
})

describe('projectListQuerySchema', () => {
  it('默认分页与排序，拒绝非法状态/排序字段', () => {
    expect(projectListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    })
    expect(
      projectListQuerySchema.parse({ status: 'archived', sortBy: 'updatedAt', sortOrder: 'asc' })
        .sortBy,
    ).toBe('updatedAt')
    expect(projectListQuerySchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(projectListQuerySchema.safeParse({ sortBy: 'name' }).success).toBe(false)
  })

  it('接受 personal 与合法组织 UUID 过滤，拒绝空字符串与非 UUID 垃圾值', () => {
    const orgId = '01952850-1c1a-7cc9-9d84-e3a1f42c8101'
    expect(projectListQuerySchema.parse({ orgId: 'personal' }).orgId).toBe('personal')
    expect(projectListQuerySchema.parse({ orgId }).orgId).toBe(orgId)
    expect(projectListQuerySchema.safeParse({ orgId: '' }).success).toBe(false)
    expect(projectListQuerySchema.safeParse({ orgId: 'o1' }).success).toBe(false)
    expect(projectListQuerySchema.safeParse({ orgId: 'garbage' }).success).toBe(false)
  })
})

describe('projectSchema', () => {
  it('要求 orgId 字段（null 表示个人项目）', () => {
    const base = {
      id: 'p1',
      name: '项目',
      description: null,
      status: 'active',
      ownerId: 'u1',
      role: 'owner',
      createdAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T10:00:00.000Z',
    }
    expect(projectSchema.safeParse(base).success).toBe(false)
    expect(projectSchema.parse({ ...base, orgId: null }).orgId).toBeNull()
    expect(projectSchema.parse({ ...base, orgId: 'o1' }).orgId).toBe('o1')
    expect(PERSONAL_ORGANIZATION_FILTER).toBe('personal')
  })
})

describe('projectMemberSchema', () => {
  it('输出 imageUrl', () => {
    const parsed = projectMemberSchema.parse({
      projectId: 'p1',
      userId: 'u1',
      email: 'a@b.com',
      name: 'Alice',
      imageUrl: null,
      role: 'member',
      joinedAt: '2026-12-20T00:00:00.000Z',
    })
    expect(parsed.imageUrl).toBeNull()
  })
})

describe('addProjectMemberSchema', () => {
  it('去空格、小写化并校验邮箱', () => {
    expect(addProjectMemberSchema.parse({ email: '  Foo@Bar.COM ' })).toEqual({
      email: 'foo@bar.com',
    })
    expect(addProjectMemberSchema.safeParse({ email: 'not-an-email' }).success).toBe(false)
  })
})

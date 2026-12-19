import { expect, it } from 'vitest'
import {
  projectMemberFormSchema,
  toAddProjectMemberInput,
} from '@/features/projects/project-member-form'

it('成员邮箱必填、格式合法并 trim 小写化', () => {
  expect(projectMemberFormSchema.safeParse({ email: '  ' }).success).toBe(false)
  expect(projectMemberFormSchema.safeParse({ email: 'bad' }).success).toBe(false)
  expect(toAddProjectMemberInput({ email: '  Foo@Bar.COM ' })).toEqual({ email: 'foo@bar.com' })
})

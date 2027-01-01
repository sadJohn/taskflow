import type { ProjectMemberDto } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { resolveTaskAssignee } from '@/features/tasks/task-assignee'

function member(overrides: Partial<ProjectMemberDto> = {}): ProjectMemberDto {
  return {
    projectId: 'p1',
    userId: 'u1',
    email: 'u1@example.com',
    name: '用户一',
    imageUrl: null,
    role: 'member',
    joinedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('resolveTaskAssignee', () => {
  it('assigneeId 命中成员表时返回负责人摘要', () => {
    const members = [
      member(),
      member({ userId: 'u2', name: '用户二', imageUrl: 'https://example.com/a.png' }),
    ]
    expect(resolveTaskAssignee('u2', members)).toEqual({
      id: 'u2',
      name: '用户二',
      imageUrl: 'https://example.com/a.png',
    })
  })

  it('assigneeId 为 null 时返回 null', () => {
    expect(resolveTaskAssignee(null, [member()])).toBeNull()
  })

  it('assigneeId 不在成员表中时返回 null', () => {
    expect(resolveTaskAssignee('u-missing', [member()])).toBeNull()
  })
})

import type { ProjectMemberDto } from '@repo/shared'

export interface TaskAssignee {
  id: string
  name: string
  imageUrl: string | null
}

/** 解析任务负责人摘要：assigneeId 为空或不在成员表中时返回 null。 */
export function resolveTaskAssignee(
  assigneeId: string | null,
  members: ProjectMemberDto[],
): TaskAssignee | null {
  if (!assigneeId) return null
  const member = members.find((item) => item.userId === assigneeId)
  if (!member) return null
  return { id: member.userId, name: member.name, imageUrl: member.imageUrl }
}

import { type Database, schema } from '@repo/db'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { projectOrganizationGate } from '../projects/project-visibility.js'

/**
 * 任务对用户可见的统一 SQL 条件：个人任务仅创建者可见，项目任务对项目成员可见。
 * 任务列表、详情与仪表盘统计必须复用同一条件，避免权限口径漂移。
 */
export function visibleTaskCondition(db: Database, userId: string) {
  return or(
    and(isNull(schema.task.projectId), eq(schema.task.userId, userId)),
    inArray(
      schema.task.projectId,
      db
        .select({ projectId: schema.projectMember.projectId })
        .from(schema.projectMember)
        .innerJoin(schema.project, eq(schema.project.id, schema.projectMember.projectId))
        .where(and(eq(schema.projectMember.userId, userId), projectOrganizationGate(db, userId))),
    ),
  )
}

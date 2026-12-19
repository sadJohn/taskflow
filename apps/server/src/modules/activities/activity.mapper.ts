import { type ActivityDto, activityDataSchema } from '@repo/shared'
import type { ActivityWithActorRow } from './activity.repository.js'

export function toActivityDto(row: ActivityWithActorRow): ActivityDto {
  return {
    id: row.id,
    projectId: row.projectId,
    taskId: row.taskId,
    actorId: row.actorId,
    actorName: row.actorName,
    type: row.type,
    data: activityDataSchema.parse(row.data),
    createdAt: row.createdAt.toISOString(),
  }
}

import { MAX_PAGE_SIZE, type TaskListQuery, taskListQuerySchema } from '@repo/shared'
import { z } from 'zod'

// 前端任务列表默认每页 5 条，不影响后端通用的分页默认值
const taskListSearchSchema = taskListQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(5),
})

export const DEFAULT_TASK_LIST_QUERY: TaskListQuery = taskListSearchSchema.parse({})

export function parseTaskListSearch(search: Record<string, unknown>): TaskListQuery {
  const result = taskListSearchSchema.safeParse(search)
  return result.success ? result.data : DEFAULT_TASK_LIST_QUERY
}

export function isSameTaskListQuery(a: TaskListQuery, b: TaskListQuery): boolean {
  return (
    a.page === b.page &&
    a.pageSize === b.pageSize &&
    a.status === b.status &&
    a.priority === b.priority &&
    a.q === b.q &&
    a.sortBy === b.sortBy &&
    a.sortOrder === b.sortOrder &&
    a.projectId === b.projectId &&
    a.dueScope === b.dueScope &&
    a.timezone === b.timezone
  )
}

import { MAX_PAGE_SIZE, type ProjectListQuery, projectListQuerySchema } from '@repo/shared'
import { z } from 'zod'

// 前端项目列表默认每页 5 条，不影响后端通用的分页默认值
const projectListSearchSchema = projectListQuerySchema.extend({
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(5),
})

export const DEFAULT_PROJECT_LIST_QUERY: ProjectListQuery = projectListSearchSchema.parse({})

export function parseProjectListSearch(search: Record<string, unknown>): ProjectListQuery {
  const result = projectListSearchSchema.safeParse(search)
  return result.success ? result.data : DEFAULT_PROJECT_LIST_QUERY
}

export const PROJECT_OPTIONS_QUERY: ProjectListQuery = {
  page: 1,
  pageSize: MAX_PAGE_SIZE,
  sortBy: 'createdAt',
  sortOrder: 'desc',
}

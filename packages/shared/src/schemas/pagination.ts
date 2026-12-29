import { z } from 'zod'

export const DEFAULT_PAGE = 1
export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100

export const sortOrderSchema = z.enum(['asc', 'desc'])
export type SortOrder = z.infer<typeof sortOrderSchema>

/**
 * 通用分页 query 契约。page 从 1 开始；pageSize 设上限，避免一次拉取过多数据。
 * 排序字段请各接口用 z.enum([...]) 白名单自行扩展，不在此放自由字符串以防注入。
 */
export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(DEFAULT_PAGE),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
})

export type PaginationQuery = z.infer<typeof paginationQuerySchema>

/**
 * 游标分页 query 契约。cursor 为不透明字符串，缺省表示取第一页；
 * pageSize 设上限，避免一次拉取过多数据。
 */
export const cursorPaginationQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
})

export type CursorPaginationQuery = z.infer<typeof cursorPaginationQuerySchema>

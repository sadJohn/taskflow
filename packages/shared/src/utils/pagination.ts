import { z } from 'zod'
import type { PaginationQuery } from '../schemas/pagination.js'
import type { Paginated } from '../types/response.js'

const cursorPayloadSchema = z.object({
  createdAt: z.iso.datetime(),
  id: z.string().min(1),
})

export interface CursorPayload {
  createdAt: string
  id: string
}

/** 把 1-based 分页参数转换为 SQL 的 limit/offset。 */
export function toOffsetPagination(query: PaginationQuery): { limit: number; offset: number } {
  return { limit: query.pageSize, offset: (query.page - 1) * query.pageSize }
}

/** 组装标准分页响应体，与 Paginated<T> 对齐。 */
export function paginate<T>(items: T[], total: number, query: PaginationQuery): Paginated<T> {
  return { items, total, page: query.page, pageSize: query.pageSize }
}

// 游标仅在服务端编解码，前端只透传不透明字符串，因此直接使用 Node Buffer
/** 把排序键 (createdAt, id) 编码为对客户端不透明的游标。 */
export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

/** 解码游标；格式非法或字段缺失时返回 null，由调用方按校验失败处理。 */
export function decodeCursor(cursor: string): CursorPayload | null {
  // Buffer 对 base64url 的解码较宽松，先校验字符集与长度避免把非法输入解成乱码
  if (!/^[A-Za-z0-9_-]+$/.test(cursor) || cursor.length % 4 === 1) return null
  try {
    const json = Buffer.from(cursor, 'base64url').toString('utf8')
    const parsed = cursorPayloadSchema.safeParse(JSON.parse(json))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

import { Body, Query } from '@nestjs/common'
import type { z } from 'zod'
import { ZodValidationPipe } from '../pipes/zod-validation.pipe.js'

/**
 * 请求体校验语法糖：等价于 @Body(new ZodValidationPipe(schema))。
 * 用法：@ZodBody(createTaskSchema) body: CreateTaskInput
 */
export function ZodBody<T extends z.ZodType>(schema: T) {
  return Body(new ZodValidationPipe(schema))
}

/**
 * 查询参数校验语法糖：等价于 @Query(new ZodValidationPipe(schema))。
 * 用法：@ZodQuery(taskListQuerySchema) query: TaskListQuery
 */
export function ZodQuery<T extends z.ZodType>(schema: T) {
  return Query(new ZodValidationPipe(schema))
}

import { Injectable, type PipeTransform } from '@nestjs/common'
import type { z } from 'zod'
import { ValidationException } from '../exceptions/validation.exception.js'

/**
 * 基于 zod 的按参数校验管道：用 safeParseAsync 拿到含稳定 code 的 ZodIssue，
 * 失败抛 ValidationException，由全局异常过滤器翻译后输出 data.issues。
 *
 * 用异步版本是为了兼容带异步 refine / transform 的 schema，
 * 同步 schema 下 zod 内部直接返回结果，额外开销仅一次微任务。
 *
 * 用法（推荐）：@ZodBody(createUserSchema) / @ZodQuery(querySchema)；
 * 也可直接 @Body(new ZodValidationPipe(schema)) 与 @ValidatedHeaders 组合使用。
 */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType>
  implements PipeTransform<unknown, Promise<z.infer<T>>>
{
  constructor(private readonly schema: T) {}

  async transform(value: unknown): Promise<z.infer<T>> {
    const result = await this.schema.safeParseAsync(value)
    if (!result.success) {
      throw new ValidationException(result.error.issues)
    }
    return result.data
  }
}

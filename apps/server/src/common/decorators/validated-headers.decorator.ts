import { createParamDecorator, type ExecutionContext } from '@nestjs/common'

interface HeadersRequest {
  headers: Record<string, string | string[] | undefined>
}

/**
 * 提取指定请求头并支持参数级 Pipe（Nest 的 @Headers 不支持 Pipe）。
 * 用法：@ValidatedHeaders('idempotency-key', new ZodValidationPipe(schema))
 */
export const ValidatedHeaders = createParamDecorator(
  (property: string, context: ExecutionContext): string | undefined => {
    const headers = context.switchToHttp().getRequest<HeadersRequest>().headers
    const value = headers[property.toLowerCase()]
    return Array.isArray(value) ? value[0] : value
  },
)

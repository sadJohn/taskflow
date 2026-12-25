import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common'
import type { NodeRequest, NodeResponse } from '@nestjs/platform-node'
import { type ApiResponse, ErrorCode, MessageKey, type ValidationErrorData } from '@repo/shared'
import { BusinessException } from '../exceptions/business.exception.js'
import { ValidationException } from '../exceptions/validation.exception.js'
import { resolveLanguage, translate } from '../i18n/translate.js'
import { readRequestIdHeader } from '../middleware/request-id.middleware.js'

interface ErrorDescriptor {
  code: string
  messageKey: string
}

/** HTTP 状态码兜底映射，仅用于非 BusinessException 的框架异常。 */
const STATUS_DESCRIPTOR: Record<number, ErrorDescriptor> = {
  [HttpStatus.BAD_REQUEST]: {
    code: ErrorCode.ValidationError,
    messageKey: MessageKey.ValidationError,
  },
  [HttpStatus.UNAUTHORIZED]: {
    code: ErrorCode.Unauthorized,
    messageKey: MessageKey.Unauthorized,
  },
  [HttpStatus.FORBIDDEN]: {
    code: ErrorCode.Forbidden,
    messageKey: MessageKey.Forbidden,
  },
  [HttpStatus.NOT_FOUND]: {
    code: ErrorCode.NotFound,
    messageKey: MessageKey.NotFound,
  },
}

/**
 * 全局异常过滤器：把 BusinessException 与框架异常统一包装为 ApiResponse。
 * 5xx 仅记录结构化日志（含堆栈），对外隐藏堆栈与数据库底层报错，返回通用安全提示。
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const request = ctx.getRequest<NodeRequest>()
    const response = ctx.getResponse<NodeResponse>()
    const lang = resolveLanguage(request.headers['accept-language'])
    const requestId = readRequestIdHeader(request.headers) ?? '-'

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR
    const descriptor = this.describe(exception, status)
    const params = exception instanceof BusinessException ? exception.params : undefined

    const logFields = {
      requestId,
      method: request.method ?? '-',
      url: request.url ?? '-',
      status,
      code: descriptor.code,
    }

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        {
          ...logFields,
          err: exception instanceof Error ? exception : new Error(String(exception)),
        },
        '请求处理失败',
      )
    } else if (exception instanceof ValidationException) {
      this.logger.warn({ ...logFields, issues: exception.issues }, '请求校验失败')
    } else {
      this.logger.warn(logFields, '请求处理失败')
    }

    const data: ValidationErrorData | null =
      exception instanceof ValidationException
        ? {
            issues: exception.issues.map((issue) => ({
              path: issue.path,
              messageKey: issue.messageKey,
              message: translate(issue.messageKey, { lang }),
            })),
          }
        : null

    const body: ApiResponse<unknown> = {
      code: descriptor.code,
      messageKey: descriptor.messageKey,
      message: translate(descriptor.messageKey, { lang, params }),
      data,
      timestamp: Date.now(),
    }

    response.status(status).json(body)
  }

  private describe(exception: unknown, status: number): ErrorDescriptor {
    if (exception instanceof BusinessException) {
      return { code: exception.code, messageKey: exception.messageKey }
    }

    return (
      STATUS_DESCRIPTOR[status] ?? {
        code: ErrorCode.InternalError,
        messageKey: MessageKey.InternalError,
      }
    )
  }
}

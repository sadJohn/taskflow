import { HttpException, HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { ERROR_CODE_HTTP_STATUS, ERROR_CODE_MESSAGE_KEY } from './error-defaults.js'

/**
 * 业务异常：携带标准业务错误码与 i18n 翻译 Key，由全局异常过滤器统一翻译并包装。
 * Service 层禁止直接抛带硬编码文案的 HttpException。
 *
 * 错误码与翻译 Key 一一对应时（见 error-defaults.ts）可省略 messageKey；
 * HTTP 状态码由错误码映射统一决定，也无需传入。
 */
export class BusinessException extends HttpException {
  readonly code: ErrorCode
  readonly messageKey: string
  readonly params?: Record<string, string | number>

  constructor(
    code: ErrorCode,
    messageKey: string = ERROR_CODE_MESSAGE_KEY[code] ?? MessageKey.InternalError,
    params?: Record<string, string | number>,
    httpStatus: HttpStatus = ERROR_CODE_HTTP_STATUS[code] ?? HttpStatus.BAD_REQUEST,
  ) {
    super(messageKey, httpStatus)
    this.code = code
    this.messageKey = messageKey
    this.params = params
  }
}

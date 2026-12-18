import {
  type ArgumentsHost,
  BadRequestException,
  HttpStatus,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'
import { AllExceptionsFilter } from '../../../src/common/filters/all-exceptions.filter.js'

interface MockResponse {
  statusCode?: number
  body?: Record<string, unknown>
  status: (code: number) => MockResponse
  json: (body: Record<string, unknown>) => MockResponse
}

function createHost(headers: Record<string, string | undefined> = {}): {
  host: ArgumentsHost
  response: MockResponse
} {
  const response: MockResponse = {
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }

  const host = {
    switchToHttp: () => ({
      getRequest: () => ({
        headers,
        method: 'GET',
        url: '/api/test',
      }),
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost

  return { host, response }
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => {
    // 避免测试输出被业务日志污染
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('BusinessException 按自身错误码、状态码与语言输出', () => {
    const filter = new AllExceptionsFilter()
    const { host, response } = createHost({ 'accept-language': 'en-US' })
    const exception = new BusinessException(
      ErrorCode.ServiceUnavailable,
      MessageKey.ServiceUnavailable,
      undefined,
      HttpStatus.SERVICE_UNAVAILABLE,
    )

    filter.catch(exception, host)

    expect(response.statusCode).toBe(HttpStatus.SERVICE_UNAVAILABLE)
    expect(response.body).toMatchObject({
      code: ErrorCode.ServiceUnavailable,
      messageKey: MessageKey.ServiceUnavailable,
      message: 'Service temporarily unavailable, please try again later',
      data: null,
    })
    expect(typeof response.body?.timestamp).toBe('number')
  })

  it('ValidationException 输出按语言翻译后的 data.issues', () => {
    const filter = new AllExceptionsFilter()
    const { host, response } = createHost({ 'accept-language': 'en-US' })
    const exception = new ValidationException([
      { code: 'too_small', message: 'too small', path: ['name'] },
      { code: 'unknown_code', message: 'unknown', path: [] },
    ])

    filter.catch(exception, host)

    expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST)
    expect(response.body).toMatchObject({
      code: ErrorCode.ValidationError,
      messageKey: MessageKey.ValidationError,
      message: 'Request validation failed',
      data: {
        issues: [
          {
            path: ['name'],
            messageKey: 'validation.too_small',
            message: 'Value is below the allowed range',
          },
          {
            path: [],
            messageKey: MessageKey.ValidationError,
            message: 'Request validation failed',
          },
        ],
      },
    })
  })

  it('框架 HTTP 异常按状态码映射标准错误码', () => {
    const filter = new AllExceptionsFilter()
    const { host, response } = createHost()

    filter.catch(new NotFoundException('missing'), host)

    expect(response.statusCode).toBe(HttpStatus.NOT_FOUND)
    expect(response.body).toMatchObject({
      code: ErrorCode.NotFound,
      messageKey: MessageKey.NotFound,
      message: '请求的资源不存在',
      data: null,
    })
  })

  it('BadRequestException 映射为 VALIDATION_ERROR', () => {
    const filter = new AllExceptionsFilter()
    const { host, response } = createHost()

    filter.catch(new BadRequestException('bad'), host)

    expect(response.statusCode).toBe(HttpStatus.BAD_REQUEST)
    expect(response.body).toMatchObject({
      code: ErrorCode.ValidationError,
      messageKey: MessageKey.ValidationError,
    })
  })

  it('未捕获异常统一返回 500 通用提示，不暴露堆栈与底层报错', () => {
    const filter = new AllExceptionsFilter()
    const { host, response } = createHost({ 'x-request-id': 'req-1' })

    filter.catch(new Error('database connection refused: secret detail'), host)

    expect(response.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR)
    expect(response.body).toMatchObject({
      code: ErrorCode.InternalError,
      messageKey: MessageKey.InternalError,
      message: '服务器内部错误，请稍后重试',
      data: null,
    })
    expect(JSON.stringify(response.body)).not.toContain('database connection refused')
    expect(Logger.prototype.error).toHaveBeenCalled()
  })
})

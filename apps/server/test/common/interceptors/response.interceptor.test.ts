import type { CallHandler, ExecutionContext } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { lastValueFrom, of } from 'rxjs'
import { describe, expect, it } from 'vitest'
import { ResponseInterceptor } from '../../../src/common/interceptors/response.interceptor.js'

function createContext(acceptLanguage?: string): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        headers: acceptLanguage ? { 'accept-language': acceptLanguage } : {},
      }),
    }),
  } as unknown as ExecutionContext
}

function createNext(data: unknown): CallHandler {
  return { handle: () => of(data) }
}

describe('ResponseInterceptor', () => {
  it('把原始数据包装为统一响应并按默认语言翻译', async () => {
    const interceptor = new ResponseInterceptor()
    const body = await lastValueFrom(
      interceptor.intercept(createContext(), createNext({ id: 'user-1' })),
    )

    expect(body).toMatchObject({
      code: ErrorCode.Success,
      messageKey: MessageKey.Success,
      message: '操作成功',
      data: { id: 'user-1' },
    })
    expect(typeof body.timestamp).toBe('number')
  })

  it('按 Accept-Language 返回英文 message', async () => {
    const interceptor = new ResponseInterceptor()
    const body = await lastValueFrom(
      interceptor.intercept(createContext('en-US,en;q=0.9'), createNext(null)),
    )

    expect(body.message).toBe('Operation succeeded')
    expect(body.data).toBeNull()
  })
})

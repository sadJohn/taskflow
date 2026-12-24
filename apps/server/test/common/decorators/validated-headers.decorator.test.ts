import type { ExecutionContext } from '@nestjs/common'
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ValidatedHeaders } from '../../../src/common/decorators/validated-headers.decorator.js'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'
import { ZodValidationPipe } from '../../../src/common/pipes/zod-validation.pipe.js'

interface HeaderArgMetadata {
  index: number
  data: string
  pipes: unknown[]
  factory: (property: string, context: ExecutionContext) => string | undefined
}

const pipe = new ZodValidationPipe(z.string().min(1))

class DummyController {
  handler(
    @ValidatedHeaders('idempotency-key', pipe)
    _idempotencyKey: string | undefined,
  ): void {}
}

const metadata = Reflect.getMetadata(ROUTE_ARGS_METADATA, DummyController, 'handler') as Record<
  string,
  HeaderArgMetadata
>
const headerEntry = Object.values(metadata)[0] as HeaderArgMetadata

function contextWithHeaders(headers: Record<string, string | string[] | undefined>) {
  return {
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext
}

describe('ValidatedHeaders', () => {
  it('按小写属性名提取请求头并保留参数级管道', () => {
    expect(headerEntry.data).toBe('idempotency-key')
    expect(headerEntry.pipes).toEqual([pipe])
    expect(
      headerEntry.factory('idempotency-key', contextWithHeaders({ 'idempotency-key': 'key-1' })),
    ).toBe('key-1')
  })

  it('请求头缺失时返回 undefined', () => {
    expect(headerEntry.factory('idempotency-key', contextWithHeaders({}))).toBeUndefined()
  })

  it('绑定的 ZodValidationPipe 校验失败时抛出 ValidationException', async () => {
    await expect(pipe.transform('')).rejects.toBeInstanceOf(ValidationException)
  })
})

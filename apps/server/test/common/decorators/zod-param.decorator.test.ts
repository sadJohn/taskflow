import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ZodBody, ZodQuery } from '../../../src/common/decorators/zod-param.decorator.js'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'
import { ZodValidationPipe } from '../../../src/common/pipes/zod-validation.pipe.js'

// Nest 内部的参数类型枚举：BODY = 3，QUERY = 4（未公开导出，故在此声明）
const ROUTE_PARAM_BODY = 3
const ROUTE_PARAM_QUERY = 4

interface ParamMetadata {
  index: number
  data: unknown
  pipes: unknown[]
}

const bodySchema = z.object({ title: z.string().min(1) })
const querySchema = z.object({ page: z.coerce.number().int().min(1).default(1) })

class DummyController {
  handler(@ZodBody(bodySchema) _body: unknown, @ZodQuery(querySchema) _query: unknown): void {}
}

const metadata = Reflect.getMetadata(ROUTE_ARGS_METADATA, DummyController, 'handler') as Record<
  string,
  ParamMetadata
>

describe('ZodBody / ZodQuery', () => {
  it('分别绑定到请求体与查询参数', () => {
    expect(metadata).toHaveProperty(`${ROUTE_PARAM_BODY}:0`)
    expect(metadata).toHaveProperty(`${ROUTE_PARAM_QUERY}:1`)
  })

  it('绑定按 schema 校验的管道', async () => {
    const bodyPipe = metadata[`${ROUTE_PARAM_BODY}:0`]?.pipes[0]
    expect(bodyPipe).toBeInstanceOf(ZodValidationPipe)
    await expect(
      (bodyPipe as ZodValidationPipe<typeof bodySchema>).transform({ title: 'alice' }),
    ).resolves.toEqual({ title: 'alice' })
    await expect(
      (bodyPipe as ZodValidationPipe<typeof bodySchema>).transform({ title: '' }),
    ).rejects.toBeInstanceOf(ValidationException)

    const queryPipe = metadata[`${ROUTE_PARAM_QUERY}:1`]?.pipes[0]
    expect(queryPipe).toBeInstanceOf(ZodValidationPipe)
    await expect(
      (queryPipe as ZodValidationPipe<typeof querySchema>).transform({}),
    ).resolves.toEqual({ page: 1 })
  })
})

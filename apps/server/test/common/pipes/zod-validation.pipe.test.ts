import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'
import { ZodValidationPipe } from '../../../src/common/pipes/zod-validation.pipe.js'

const schema = z.object({
  name: z.string().min(1),
  age: z.number().int().min(0).optional(),
})

describe('ZodValidationPipe', () => {
  it('校验通过时返回解析后的数据（剔除未声明字段）', async () => {
    const pipe = new ZodValidationPipe(schema)

    await expect(pipe.transform({ name: 'alice', age: 18, extra: true })).resolves.toEqual({
      name: 'alice',
      age: 18,
    })
  })

  it('校验失败时抛出 ValidationException 并映射字段 messageKey', async () => {
    const pipe = new ZodValidationPipe(schema)

    try {
      await pipe.transform({ name: '', age: 'x' })
      expect.unreachable('应当抛出 ValidationException')
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationException)
      const exception = error as ValidationException
      expect(exception.messageKey).toBe('common.validation_error')
      expect(exception.issues).toEqual([
        { path: ['name'], messageKey: 'validation.too_small' },
        { path: ['age'], messageKey: 'validation.invalid_type' },
      ])
    }
  })

  it('支持异步 refine 的 schema', async () => {
    const asyncSchema = z.object({
      email: z.string().refine(async (value) => value.includes('@'), { message: 'invalid email' }),
    })
    const pipe = new ZodValidationPipe(asyncSchema)

    await expect(pipe.transform({ email: 'alice@example.com' })).resolves.toEqual({
      email: 'alice@example.com',
    })

    await expect(pipe.transform({ email: 'alice' })).rejects.toBeInstanceOf(ValidationException)
  })
})

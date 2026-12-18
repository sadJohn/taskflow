import { HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'

describe('ValidationException', () => {
  it('继承 BusinessException 并使用 400 + 标准校验错误码', () => {
    const exception = new ValidationException([])

    expect(exception.code).toBe(ErrorCode.ValidationError)
    expect(exception.messageKey).toBe(MessageKey.ValidationError)
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST)
    expect(exception.issues).toEqual([])
  })

  it('把 issue code 映射为 messageKey，未知 code 回退通用校验文案', () => {
    const exception = new ValidationException([
      { code: 'too_big', message: 'too big', path: ['profile', 'age'] },
      { code: 'unknown_code', message: 'unknown', path: ['email'] },
    ])

    expect(exception.issues).toEqual([
      { path: ['profile', 'age'], messageKey: 'validation.too_big' },
      { path: ['email'], messageKey: MessageKey.ValidationError },
    ])
  })

  it('字符串化对象形式的路径段并兼容缺失路径', () => {
    const exception = new ValidationException([
      { code: 'unrecognized_keys', message: 'unrecognized', path: [{ key: 'extra' }] },
      { code: 'custom', message: 'custom' },
    ])

    expect(exception.issues).toEqual([
      { path: ['extra'], messageKey: 'validation.unrecognized_keys' },
      { path: [], messageKey: 'validation.custom' },
    ])
  })
})

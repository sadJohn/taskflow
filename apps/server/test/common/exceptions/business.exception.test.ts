import { HttpStatus } from '@nestjs/common'
import { ErrorCode, MessageKey } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { BusinessException } from '../../../src/common/exceptions/business.exception.js'
import { ValidationException } from '../../../src/common/exceptions/validation.exception.js'

describe('BusinessException 默认映射', () => {
  it('按错误码取默认状态与默认翻译 Key，无需调用方重复传参', () => {
    const notFound = new BusinessException(ErrorCode.NotFound, MessageKey.TaskNotFound)
    expect(notFound.getStatus()).toBe(HttpStatus.NOT_FOUND)
    expect(notFound.messageKey).toBe(MessageKey.TaskNotFound)

    const forbidden = new BusinessException(ErrorCode.Forbidden)
    expect(forbidden.getStatus()).toBe(HttpStatus.FORBIDDEN)
    expect(forbidden.messageKey).toBe(MessageKey.Forbidden)

    expect(new BusinessException(ErrorCode.IdempotencyKeyConflict).getStatus()).toBe(
      HttpStatus.CONFLICT,
    )
    expect(new BusinessException(ErrorCode.StorageUnavailable).getStatus()).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    )
    expect(new BusinessException(ErrorCode.TooManyRequests).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    )
  })

  it('未登记的错误码回退 400，仍可显式覆盖状态', () => {
    expect(new BusinessException(ErrorCode.ConfirmationMismatch).getStatus()).toBe(
      HttpStatus.BAD_REQUEST,
    )

    expect(
      new BusinessException(
        ErrorCode.NotFound,
        MessageKey.TaskNotFound,
        undefined,
        HttpStatus.UNPROCESSABLE_ENTITY,
      ).getStatus(),
    ).toBe(HttpStatus.UNPROCESSABLE_ENTITY)
  })

  it('校验异常走 400', () => {
    expect(new ValidationException([]).getStatus()).toBe(HttpStatus.BAD_REQUEST)
  })
})

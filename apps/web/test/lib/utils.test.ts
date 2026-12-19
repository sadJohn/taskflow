import { describe, expect, it } from 'vitest'
import { translateKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { cn, getErrorMessage } from '@/lib/utils'

describe('cn', () => {
  it('合并 class 并以后传入的 Tailwind 冲突类为准', () => {
    expect(cn('p-2', false, 'p-4')).toBe('p-4')
  })
})

describe('getErrorMessage', () => {
  it('优先展示 ApiError 的后端 message，其次 Error.message，未知错误回退通用文案', () => {
    expect(
      getErrorMessage(new ApiError({ code: 'NOT_FOUND', status: 404, message: '任务不存在' })),
    ).toBe('任务不存在')
    expect(getErrorMessage(new Error('boom'))).toBe('boom')
    expect(getErrorMessage('unknown')).toBe(translateKey('common.internal_error'))
  })
})

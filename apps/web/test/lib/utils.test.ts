import { toast } from 'sonner'
import { describe, expect, it, vi } from 'vitest'
import { translateKey } from '@/i18n'
import { ApiError } from '@/lib/api-error'
import { cn, getAvatarInitials, getSafeRedirect, toastError, toastSuccess } from '@/lib/utils'

describe('cn', () => {
  it('合并 class 并以后传入的 Tailwind 冲突类为准', () => {
    expect(cn('p-2', false, 'p-4')).toBe('p-4')
  })
})

describe('getAvatarInitials', () => {
  it('取首个非空白字符并大写，空字符串返回问号', () => {
    expect(getAvatarInitials(' alice ')).toBe('A')
    expect(getAvatarInitials('张三')).toBe('张')
    expect(getAvatarInitials('')).toBe('?')
  })
})

describe('getSafeRedirect', () => {
  it('允许任意站内路径，并拒绝外站、协议相对地址与路径穿越', () => {
    expect(getSafeRedirect('/tasks')).toBe('/tasks')
    expect(getSafeRedirect('/settings/profile?tab=security#top')).toBe(
      '/settings/profile?tab=security#top',
    )
    expect(getSafeRedirect('/tasks/abc?page=2')).toBe('/tasks/abc?page=2')
    expect(getSafeRedirect(undefined)).toBe('/tasks')
    expect(getSafeRedirect(undefined, '/')).toBe('/')

    expect(getSafeRedirect('https://evil.com')).toBe('/tasks')
    expect(getSafeRedirect('//evil.com/tasks')).toBe('/tasks')
    expect(getSafeRedirect('javascript:alert(1)')).toBe('/tasks')
    expect(getSafeRedirect('tasks')).toBe('/tasks')

    expect(getSafeRedirect('/tasks/../admin')).toBe('/tasks')
    expect(getSafeRedirect('/../etc/passwd')).toBe('/tasks')
    expect(getSafeRedirect('/./tasks')).toBe('/tasks')
    expect(getSafeRedirect('/%2e%2e/admin')).toBe('/tasks')
    expect(getSafeRedirect('/%2f%2fevil.com')).toBe('/tasks')
    expect(getSafeRedirect('/\\evil.com')).toBe('/tasks')
    expect(getSafeRedirect('/tasks\n')).toBe('/tasks')
  })
})

describe('toastError', () => {
  it('支持传入 i18n Key 或错误对象，错误对象优先使用 ApiError.messageKey，其余回退通用 Key', () => {
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '')
    try {
      toastError('auth.error.invalidCredentials')
      expect(errorSpy).toHaveBeenLastCalledWith(translateKey('auth.error.invalidCredentials'))

      toastError(
        new ApiError({
          code: 'NOT_FOUND',
          status: 404,
          message: '任务不存在',
          messageKey: 'task.error.not_found',
        }),
      )
      expect(errorSpy).toHaveBeenLastCalledWith(translateKey('task.error.not_found'))

      toastError(new ApiError({ code: 'NOT_FOUND', status: 404, message: 'x' }))
      expect(errorSpy).toHaveBeenLastCalledWith(translateKey('common.internal_error'))

      toastError(new Error('boom'))
      expect(errorSpy).toHaveBeenLastCalledWith(translateKey('common.internal_error'))
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('错误对象带请求号时在描述里展示，便于按请求号排查后端日志', () => {
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => '')
    try {
      toastError(
        new ApiError({
          code: 'INTERNAL_ERROR',
          status: 500,
          message: '服务器内部错误',
          messageKey: 'common.internal_error',
          requestId: 'req-123',
        }),
      )
      expect(errorSpy).toHaveBeenLastCalledWith(translateKey('common.internal_error'), {
        description: translateKey('common.request_id', undefined, { requestId: 'req-123' }),
      })
    } finally {
      errorSpy.mockRestore()
    }
  })
})

describe('toastSuccess', () => {
  it('默认展示 common.ok，也可传入指定 i18n Key', () => {
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => '')
    try {
      toastSuccess()
      expect(successSpy).toHaveBeenLastCalledWith(translateKey('common.ok'))

      toastSuccess('auth.signOutSuccess')
      expect(successSpy).toHaveBeenLastCalledWith(translateKey('auth.signOutSuccess'))
    } finally {
      successSpy.mockRestore()
    }
  })
})

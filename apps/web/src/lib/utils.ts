import { type ClassValue, clsx } from 'clsx'
import { toast } from 'sonner'
import { twMerge } from 'tailwind-merge'
import { type TranslationKey, translateKey } from '@/i18n'
import { ApiError } from './api-error'

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

// 默认跳转首页：已登录首页为仪表盘，未登录回退到登录 / 首页由路由守卫处理
const DEFAULT_REDIRECT_PATH = '/'

export function getAvatarInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  return Array.from(trimmed)[0]?.toUpperCase() ?? '?'
}

/**
 * 校验并规范化跳转地址，仅允许站内路径，防止开放重定向。
 * 外站地址、协议相对地址、路径穿越或包含控制字符的输入统一回退到 fallback。
 */
export function getSafeRedirect(
  value: string | undefined,
  fallback = DEFAULT_REDIRECT_PATH,
): string {
  if (!value) return fallback
  // 必须是以单个 `/` 开头的站内路径：`//evil.com` 会被浏览器视为协议相对外站地址，
  // 反斜杠会被 URL 解析器规范化为 `/`，控制字符则可能污染跳转目标。
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    hasControlCharacter(value)
  ) {
    return fallback
  }

  // 按原始路径逐段解码后再校验，拦截 `/tasks/../admin`、`/%2e%2e/admin`、
  // `/%2f%2fevil.com` 等路径穿越或利用编码绕过前缀检查的写法。
  const pathEnd = value.search(/[?#]/)
  const rawPath = pathEnd === -1 ? value : value.slice(0, pathEnd)
  for (const segment of rawPath.split('/')) {
    let decoded: string
    try {
      decoded = decodeURIComponent(segment)
    } catch {
      return fallback
    }
    if (
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      hasControlCharacter(decoded)
    ) {
      return fallback
    }
  }

  // 再交给浏览器同款 URL 解析器规范化，并确认结果仍位于占位源站内，
  // 避免不同解析规则差异留下漏网之鱼。
  try {
    const origin = 'http://internal.invalid'
    const url = new URL(value, origin)
    if (url.origin !== origin) return fallback
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return fallback
  }
}

/** 检测 `\r`、`\n`、`\0` 等控制字符，避免响应拆分或解析歧义。 */
function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * 统一错误 toast：可传入 i18n Key 或错误对象，错误对象优先使用 ApiError.messageKey。
 * 带请求号时（ApiError.requestId）附在描述里，便于用户反馈问题后按请求号查后端日志。
 */
export function toastError(input: unknown): void {
  const messageKey =
    typeof input === 'string'
      ? input
      : input instanceof ApiError && input.messageKey
        ? input.messageKey
        : 'common.internal_error'
  const requestId = input instanceof ApiError ? input.requestId : undefined
  const message = translateKey(messageKey)
  if (!requestId) {
    toast.error(message)
    return
  }
  toast.error(message, {
    description: translateKey('common.request_id', undefined, { requestId }),
  })
}

/** 统一成功 toast：默认展示 common.ok，可传入指定 i18n Key。 */
export function toastSuccess(messageKey: TranslationKey = 'common.ok'): void {
  toast.success(translateKey(messageKey))
}

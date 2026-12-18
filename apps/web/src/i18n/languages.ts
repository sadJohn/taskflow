export const SUPPORTED_LANGUAGES = ['zh-CN', 'en-US'] as const

export type Language = (typeof SUPPORTED_LANGUAGES)[number]

export const DEFAULT_LANGUAGE: Language = 'zh-CN'

export const LANGUAGE_STORAGE_KEY = 'app.language'

export function isSupportedLanguage(value: string): value is Language {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
}

/**
 * 将单个语言标签或 Accept-Language 风格的标签列表解析为受支持的语言。
 * 忽略 q 权重，按出现顺序取第一个可识别的语言；均未命中时回退默认语言。
 */
export function resolveLanguage(input?: string | null): Language {
  if (!input) return DEFAULT_LANGUAGE

  for (const item of input.split(',')) {
    const code = item.split(';')[0]?.trim().toLowerCase()
    if (!code) continue
    if (code.startsWith('zh')) return 'zh-CN'
    if (code.startsWith('en')) return 'en-US'
  }

  return DEFAULT_LANGUAGE
}

/** 语言选择优先级：用户上次选择 > 浏览器偏好 > 默认语言。 */
export function detectLanguage(): Language {
  const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
  if (stored && isSupportedLanguage(stored)) return stored

  return resolveLanguage(navigator.languages.join(','))
}

import type { ParseKeys, TFunction } from 'i18next'
import { i18n } from './config'
import { DEFAULT_LANGUAGE, isSupportedLanguage, type Language } from './languages'

export type { Language } from './languages'
export {
  DEFAULT_LANGUAGE,
  detectLanguage,
  isSupportedLanguage,
  LANGUAGE_STORAGE_KEY,
  resolveLanguage,
  SUPPORTED_LANGUAGES,
} from './languages'
export { i18n }

/** 语言包（以 zh-CN 为准）中存在的合法 i18n Key 联合类型。 */
export type TranslationKey = ParseKeys<'translation'>

/** 切换语言，languageChanged 事件会同步持久化并更新 <html lang>。 */
export function changeLanguage(lng: Language) {
  return i18n.changeLanguage(lng)
}

/** 当前生效语言，可作为请求头 Accept-Language 的值。 */
export function getCurrentLanguage(): Language {
  const lng = i18n.resolvedLanguage
  return lng && isSupportedLanguage(lng) ? lng : DEFAULT_LANGUAGE
}

/** 供非 React 环境（请求拦截器、toast、工具函数）直接翻译。 */
export const t: TFunction = i18n.t.bind(i18n)

/**
 * 翻译运行时才知道的 Key（如后端返回的 messageKey）。
 * Key 缺失时优先用 fallback，否则原样返回 Key，保证提示文案永不为空。
 */
export function translateKey(
  key: string,
  fallback?: string,
  params?: Record<string, unknown>,
): string {
  return i18n.t(key as never, { defaultValue: fallback ?? key, ...params })
}

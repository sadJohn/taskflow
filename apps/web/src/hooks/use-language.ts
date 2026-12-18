import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_LANGUAGE, isSupportedLanguage, type Language } from '@/i18n'

/**
 * 响应式语言状态：language 随 i18n 切换重新渲染，changeLanguage 收窄为受支持语言，
 * 避免业务代码里散落 'zh-CN' | 'en-US' 字面量或未校验的字符串。
 */
export function useLanguage() {
  const { i18n } = useTranslation()

  const resolved = i18n.resolvedLanguage
  const language: Language = resolved && isSupportedLanguage(resolved) ? resolved : DEFAULT_LANGUAGE

  const changeLanguage = useCallback((lng: Language) => i18n.changeLanguage(lng), [i18n])

  return { language, changeLanguage }
}

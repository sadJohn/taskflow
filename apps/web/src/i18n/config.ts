import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import {
  DEFAULT_LANGUAGE,
  detectLanguage,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
} from './languages'
import { resources } from './resources'

export const i18n = i18next.createInstance()

i18n.use(initReactI18next).init({
  resources,
  lng: detectLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  defaultNS: 'translation',
  ns: ['translation'],
  returnNull: false,
  // React 已做 XSS 转义，此处若再转义会把文案中的引号渲染成实体
  interpolation: { escapeValue: false },
})

/** 持久化用户语言选择并同步 <html lang>，保证刷新后语言一致且利于无障碍/SEO。 */
function syncDocumentLanguage(lng: string) {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lng)
  document.documentElement.lang = lng
}

i18n.on('languageChanged', syncDocumentLanguage)
syncDocumentLanguage(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE)

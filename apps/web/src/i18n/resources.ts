import type { Language } from './languages'
import enUS from './locales/en-US.json'
import zhCN from './locales/zh-CN.json'

/**
 * 语言包资源。zh-CN 为基准语言，新增 Key 时先补 zh-CN，再同步 en-US，
 * 类型推断以 zh-CN 为准（见 i18next.d.ts），缺漏的英文 Key 会退化为 Key 本身。
 */
export const resources = {
  'zh-CN': { translation: zhCN },
  'en-US': { translation: enUS },
} as const satisfies Record<Language, { translation: Record<string, unknown> }>

import { describe, expect, it } from 'vitest'
import { DEFAULT_LANGUAGE } from '../../../src/common/i18n/messages.js'
import { resolveLanguage, translate } from '../../../src/common/i18n/translate.js'

describe('resolveLanguage', () => {
  it('未提供 Accept-Language 时回退默认语言', () => {
    expect(resolveLanguage()).toBe(DEFAULT_LANGUAGE)
    expect(resolveLanguage('')).toBe(DEFAULT_LANGUAGE)
  })

  it('命中 en 时返回 en-US', () => {
    expect(resolveLanguage('en-US,en;q=0.9')).toBe('en-US')
    expect(resolveLanguage('EN')).toBe('en-US')
  })

  it('其他语言回退默认语言', () => {
    expect(resolveLanguage('zh-CN,zh;q=0.9')).toBe(DEFAULT_LANGUAGE)
    expect(resolveLanguage('fr-FR')).toBe(DEFAULT_LANGUAGE)
  })
})

describe('translate', () => {
  it('按语言返回对应文案', () => {
    expect(translate('common.ok', { lang: 'zh-CN' })).toBe('操作成功')
    expect(translate('common.ok', { lang: 'en-US' })).toBe('Operation succeeded')
  })

  it('默认使用中文文案', () => {
    expect(translate('common.not_found')).toBe('请求的资源不存在')
  })

  it('支持 {name} 插值，缺失的参数保持占位符', () => {
    expect(translate('hello {name}, count={count}', { params: { name: 'alice', count: 3 } })).toBe(
      'hello alice, count=3',
    )
    expect(translate('hello {name}', { params: { other: 'x' } })).toBe('hello {name}')
  })

  it('Key 缺失时原样返回 Key', () => {
    expect(translate('unknown.key')).toBe('unknown.key')
  })
})

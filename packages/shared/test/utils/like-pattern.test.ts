import { describe, expect, it } from 'vitest'
import { escapeLikePattern } from '../../src/utils/like-pattern.js'

describe('escapeLikePattern', () => {
  it('转义反斜杠、百分号与下划线', () => {
    expect(escapeLikePattern('100%_a\\b')).toBe('100\\%\\_a\\\\b')
  })

  it('不含特殊字符时原样返回', () => {
    expect(escapeLikePattern('普通关键词 abc')).toBe('普通关键词 abc')
  })
})

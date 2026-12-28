import { describe, expect, it } from 'vitest'
import {
  KNOWLEDGE_CHUNK_OVERLAP,
  KNOWLEDGE_CHUNK_SIZE,
  splitKnowledgeText,
} from '../../../src/modules/ai/knowledge/knowledge-chunker.js'

describe('splitKnowledgeText', () => {
  it('空文本与纯空白文本返回空数组', async () => {
    await expect(splitKnowledgeText('a.txt', '')).resolves.toEqual([])
    await expect(splitKnowledgeText('a.md', '  \n\n  ')).resolves.toEqual([])
  })

  it('超长无分隔符文本逐级回退切分并保留重叠窗口', async () => {
    const text = 'A'.repeat(KNOWLEDGE_CHUNK_SIZE + 200)
    const chunks = await splitKnowledgeText('long.txt', text)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.map((chunk) => chunk.index)).toEqual(chunks.map((_, index) => index))
    expect(chunks.every((chunk) => chunk.content.length > 0)).toBe(true)
    const first = chunks[0]?.content ?? ''
    const second = chunks[1]?.content ?? ''
    expect(first.slice(-KNOWLEDGE_CHUNK_OVERLAP)).toBe(second.slice(0, KNOWLEDGE_CHUNK_OVERLAP))
  })

  it('中文长段落按中文分隔符切分且每段不超过分片大小', async () => {
    const sentence = '这是一个用于测试中文分片逻辑的句子。'
    const text = Array.from({ length: 120 }, () => sentence).join('')
    const chunks = await splitKnowledgeText('faq.txt', text)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(KNOWLEDGE_CHUNK_SIZE)
      expect(chunk.content).toBe(chunk.content.trim())
    }
  })

  it('Markdown 文档按标题结构切分并去除多余空行', async () => {
    const section = (title: string) =>
      `# ${title}\n\n${Array.from({ length: 60 }, () => '详细介绍该功能的用途与操作步骤。').join('')}`
    const markdown = `${section('创建项目')}\n\n\n\n${section('添加成员')}`
    const chunks = await splitKnowledgeText('manual.md', markdown)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.some((chunk) => chunk.content.includes('# 创建项目'))).toBe(true)
    expect(chunks.some((chunk) => chunk.content.includes('# 添加成员'))).toBe(true)
    expect(chunks.every((chunk) => !chunk.content.includes('\n\n\n'))).toBe(true)
  })
})

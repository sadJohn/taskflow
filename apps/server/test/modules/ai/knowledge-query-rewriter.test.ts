import { describe, expect, it, vi } from 'vitest'

const { generateTextMock } = vi.hoisted(() => ({ generateTextMock: vi.fn() }))
vi.mock('ai', () => ({ generateText: generateTextMock }))

import type { AiModelService } from '../../../src/modules/ai/ai-model.service.js'
import { KnowledgeQueryRewriter } from '../../../src/modules/ai/knowledge/knowledge-query-rewriter.js'

const model = { requireChatModel: vi.fn(() => ({ modelId: 'chat' })) } as unknown as AiModelService

describe('KnowledgeQueryRewriter', () => {
  it('无历史消息时不调用模型直接返回原提问', async () => {
    const rewriter = new KnowledgeQueryRewriter(model)
    await expect(rewriter.rewrite({ message: '如何创建项目？', history: [] })).resolves.toBe(
      '如何创建项目？',
    )
    expect(generateTextMock).not.toHaveBeenCalled()
  })

  it('有历史时只看最近 6 条且每条截断 500 字符，并限制输出 80 tokens', async () => {
    generateTextMock.mockReset()
    generateTextMock.mockResolvedValue({ text: ' 如何给项目添加成员？ ' })
    const rewriter = new KnowledgeQueryRewriter(model)
    const history = Array.from({ length: 8 }, (_, index) => ({
      role: (index % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `${index}-` + 'x'.repeat(600),
    }))
    await expect(rewriter.rewrite({ message: '那怎么给它加成员呢？', history })).resolves.toBe(
      '如何给项目添加成员？',
    )
    const options = generateTextMock.mock.calls[0]?.[0]
    expect(options.maxOutputTokens).toBe(80)
    expect(options.prompt).not.toContain('0-')
    expect(options.prompt).not.toContain('1-')
    expect(options.prompt).toContain('2-')
    expect(options.prompt).toContain('那怎么给它加成员呢？')
    expect(options.abortSignal).toBeInstanceOf(AbortSignal)
  })

  it('模型抛错、超时或返回空白时回退原始提问', async () => {
    const rewriter = new KnowledgeQueryRewriter(model)
    const history = [{ role: 'user' as const, content: '怎么创建项目？' }]
    generateTextMock.mockRejectedValueOnce(new Error('timeout'))
    await expect(rewriter.rewrite({ message: '那怎么加成员？', history })).resolves.toBe(
      '那怎么加成员？',
    )
    generateTextMock.mockResolvedValueOnce({ text: '   ' })
    await expect(rewriter.rewrite({ message: '那怎么加成员？', history })).resolves.toBe(
      '那怎么加成员？',
    )
  })
})

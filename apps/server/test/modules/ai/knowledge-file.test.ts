import { AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'
import { describe, expect, it, vi } from 'vitest'

const { extractTextMock, extractRawTextMock } = vi.hoisted(() => ({
  extractTextMock: vi.fn(),
  extractRawTextMock: vi.fn(),
}))
vi.mock('unpdf', () => ({ extractText: extractTextMock }))
vi.mock('mammoth', () => ({
  default: { extractRawText: extractRawTextMock },
  extractRawText: extractRawTextMock,
}))

import {
  detectKnowledgeExtension,
  extractKnowledgeText,
  readKnowledgeUploadBody,
  resolveKnowledgeMimeType,
} from '../../../src/modules/ai/knowledge/knowledge-file.js'

function streamOf(chunks: string[]): AsyncIterable<Uint8Array> {
  return (async function* () {
    for (const chunk of chunks) yield new TextEncoder().encode(chunk)
  })()
}

describe('knowledge-file', () => {
  it('识别扩展名并映射 MIME，不支持或无扩展名时抛业务错误', () => {
    expect(detectKnowledgeExtension('Guide.MD')).toBe('md')
    expect(detectKnowledgeExtension('faq.markdown')).toBe('markdown')
    expect(resolveKnowledgeMimeType('pdf')).toBe('application/pdf')
    expect(resolveKnowledgeMimeType('docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
    expect(() => detectKnowledgeExtension('archive.zip')).toThrowError(
      expect.objectContaining({ code: 'AI_UNSUPPORTED_FILE_TYPE' }),
    )
    expect(() => detectKnowledgeExtension('README')).toThrowError(
      expect.objectContaining({ code: 'AI_UNSUPPORTED_FILE_TYPE' }),
    )
  })

  it('读取文本类文件并归一化换行与首尾空白', async () => {
    const raw = '  第一行\r\n第二行\r\n  '
    const result = await extractKnowledgeText({
      fileName: 'faq.txt',
      bytes: new TextEncoder().encode(raw),
    })
    expect(result).toMatchObject({
      extension: 'txt',
      mimeType: 'text/plain',
      text: '第一行\n第二行',
      sizeBytes: new TextEncoder().encode(raw).length,
    })
  })

  it('提取 PDF 与 DOCX 文本', async () => {
    extractTextMock.mockResolvedValue({ text: ' PDF 内容 ', totalPages: 1 })
    await expect(
      extractKnowledgeText({ fileName: 'a.pdf', bytes: new Uint8Array([1, 2, 3]) }),
    ).resolves.toMatchObject({ extension: 'pdf', text: 'PDF 内容' })
    expect(extractTextMock).toHaveBeenCalledWith(new Uint8Array([1, 2, 3]), { mergePages: true })

    extractRawTextMock.mockResolvedValue({ value: ' DOCX 内容 ' })
    await expect(
      extractKnowledgeText({ fileName: 'a.docx', bytes: new Uint8Array([4, 5]) }),
    ).resolves.toMatchObject({ extension: 'docx', text: 'DOCX 内容' })
    expect(extractRawTextMock).toHaveBeenCalledWith({ buffer: Buffer.from([4, 5]) })
  })

  it('空文件、空白文本、超长文本分别返回明确错误码', async () => {
    await expect(
      extractKnowledgeText({ fileName: 'empty.txt', bytes: new Uint8Array() }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_EMPTY_TEXT' })
    await expect(
      extractKnowledgeText({ fileName: 'blank.md', bytes: new TextEncoder().encode('  \n ') }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_EMPTY_TEXT' })
    await expect(
      extractKnowledgeText({
        fileName: 'long.txt',
        bytes: new TextEncoder().encode('a'.repeat(200_001)),
      }),
    ).rejects.toMatchObject({ code: 'AI_DOCUMENT_TEXT_TOO_LONG' })
  })

  it('流式读取超过 5MB 立即拒绝并返回 413 业务错误', async () => {
    const big = new Uint8Array(AI_KNOWLEDGE_MAX_BYTES + 1)
    await expect(
      readKnowledgeUploadBody(
        (async function* () {
          yield big.subarray(0, 1024)
          yield big.subarray(1024)
        })(),
      ),
    ).rejects.toMatchObject({
      code: 'AI_DOCUMENT_TOO_LARGE',
      messageKey: 'ai.error.document_too_large',
    })
  })

  it('流式读取合并多个字节块', async () => {
    const bytes = await readKnowledgeUploadBody(streamOf(['hello', ' ', 'world']))
    expect(new TextDecoder().decode(bytes)).toBe('hello world')
  })
})

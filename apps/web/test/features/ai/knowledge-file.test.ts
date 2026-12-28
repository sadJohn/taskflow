import { AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'
import { describe, expect, it } from 'vitest'
import { formatFileSize, validateKnowledgeFile } from '@/features/ai/knowledge-file'

describe('knowledge-file', () => {
  it('校验扩展名白名单与 5MB 大小上限', () => {
    expect(validateKnowledgeFile({ name: 'manual.md', size: 1024 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'faq.PDF', size: 2048 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'notes.docx', size: 1024 })).toBeNull()
    expect(validateKnowledgeFile({ name: 'archive.zip', size: 1024 })).toBe(
      'admin.knowledge.validation.type',
    )
    expect(validateKnowledgeFile({ name: 'README', size: 1024 })).toBe(
      'admin.knowledge.validation.type',
    )
    expect(validateKnowledgeFile({ name: 'manual.md', size: AI_KNOWLEDGE_MAX_BYTES + 1 })).toBe(
      'admin.knowledge.validation.size',
    )
    expect(validateKnowledgeFile({ name: 'manual.md', size: AI_KNOWLEDGE_MAX_BYTES })).toBeNull()
  })

  it('格式化文件大小', () => {
    expect(formatFileSize(512)).toBe('512 B')
    expect(formatFileSize(12 * 1024)).toBe('12 KB')
    expect(formatFileSize(AI_KNOWLEDGE_MAX_BYTES)).toBe('5.0 MB')
  })
})

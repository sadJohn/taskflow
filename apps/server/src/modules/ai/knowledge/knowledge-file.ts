import {
  AI_KNOWLEDGE_EXTENSIONS,
  AI_KNOWLEDGE_MAX_BYTES,
  AI_KNOWLEDGE_MAX_TEXT_CHARS,
  type AllowedKnowledgeExtension,
  ErrorCode,
  MessageKey,
} from '@repo/shared'
import mammoth from 'mammoth'
import { extractText } from 'unpdf'
import { BusinessException } from '../../../common/exceptions/business.exception.js'

export interface ExtractedKnowledgeFile {
  extension: AllowedKnowledgeExtension
  mimeType: string
  sizeBytes: number
  text: string
}

const KNOWLEDGE_MIME_TYPES: Record<AllowedKnowledgeExtension, string> = {
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

const TEXT_EXTENSIONS: ReadonlySet<AllowedKnowledgeExtension> = new Set(['md', 'markdown', 'txt'])

const BYTES_PER_MB = 1024 * 1024

function tooLargeError(maxBytes: number): BusinessException {
  return new BusinessException(ErrorCode.AiDocumentTooLarge, MessageKey.AiDocumentTooLarge, {
    maxMb: Math.floor(maxBytes / BYTES_PER_MB),
  })
}

export function detectKnowledgeExtension(fileName: string): AllowedKnowledgeExtension {
  const dotIndex = fileName.lastIndexOf('.')
  const candidate = dotIndex === -1 ? '' : fileName.slice(dotIndex + 1).toLowerCase()
  const matched = AI_KNOWLEDGE_EXTENSIONS.find((extension) => extension === candidate)
  if (!matched) {
    throw new BusinessException(ErrorCode.AiUnsupportedFileType, MessageKey.AiUnsupportedFileType)
  }
  return matched
}

export function resolveKnowledgeMimeType(extension: AllowedKnowledgeExtension): string {
  return KNOWLEDGE_MIME_TYPES[extension]
}

/**
 * 逐块读取上传字节流，累计超出上限时立即抛 413 错误并中止读取，避免把超大文件读入内存。
 */
export async function readKnowledgeUploadBody(
  stream: AsyncIterable<Uint8Array>,
  maxBytes: number = AI_KNOWLEDGE_MAX_BYTES,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let totalBytes = 0
  for await (const chunk of stream) {
    totalBytes += chunk.length
    if (totalBytes > maxBytes) {
      throw tooLargeError(maxBytes)
    }
    chunks.push(chunk)
  }
  const merged = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

async function extractRawText(
  extension: AllowedKnowledgeExtension,
  bytes: Uint8Array,
): Promise<string> {
  if (TEXT_EXTENSIONS.has(extension)) {
    return new TextDecoder('utf-8').decode(bytes)
  }
  if (extension === 'pdf') {
    const { text } = await extractText(bytes, { mergePages: true })
    return text
  }
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) })
  return value
}

export async function extractKnowledgeText(input: {
  fileName: string
  bytes: Uint8Array
}): Promise<ExtractedKnowledgeFile> {
  const { fileName, bytes } = input
  const extension = detectKnowledgeExtension(fileName)
  if (bytes.length > AI_KNOWLEDGE_MAX_BYTES) {
    throw tooLargeError(AI_KNOWLEDGE_MAX_BYTES)
  }
  if (bytes.length === 0) {
    throw new BusinessException(ErrorCode.AiDocumentEmptyText, MessageKey.AiDocumentEmptyText)
  }

  const rawText = await extractRawText(extension, bytes)
  const text = rawText.replace(/\r\n?/g, '\n').trim()
  if (!text) {
    throw new BusinessException(ErrorCode.AiDocumentEmptyText, MessageKey.AiDocumentEmptyText)
  }
  if (text.length > AI_KNOWLEDGE_MAX_TEXT_CHARS) {
    throw new BusinessException(ErrorCode.AiDocumentTextTooLong, MessageKey.AiDocumentTextTooLong, {
      maxChars: AI_KNOWLEDGE_MAX_TEXT_CHARS,
    })
  }

  return {
    extension,
    mimeType: resolveKnowledgeMimeType(extension),
    sizeBytes: bytes.length,
    text,
  }
}

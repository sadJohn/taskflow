import { MarkdownTextSplitter, RecursiveCharacterTextSplitter } from '@langchain/textsplitters'

export const KNOWLEDGE_CHUNK_SIZE = 800
export const KNOWLEDGE_CHUNK_OVERLAP = 120
export const KNOWLEDGE_TEXT_SEPARATORS = [
  '\n\n',
  '\n',
  '。',
  '！',
  '？',
  '；',
  '. ',
  ' ',
  '',
] as const

export interface KnowledgeChunk {
  index: number
  content: string
}

function isMarkdownFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase()
  return lower.endsWith('.md') || lower.endsWith('.markdown')
}

function normalizeChunk(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function splitKnowledgeText(
  fileName: string,
  text: string,
): Promise<KnowledgeChunk[]> {
  if (!text.trim()) return []

  const normalizedText = text.replace(/\r\n?/g, '\n')
  const splitter = isMarkdownFileName(fileName)
    ? new MarkdownTextSplitter({
        chunkSize: KNOWLEDGE_CHUNK_SIZE,
        chunkOverlap: KNOWLEDGE_CHUNK_OVERLAP,
      })
    : new RecursiveCharacterTextSplitter({
        chunkSize: KNOWLEDGE_CHUNK_SIZE,
        chunkOverlap: KNOWLEDGE_CHUNK_OVERLAP,
        separators: [...KNOWLEDGE_TEXT_SEPARATORS],
      })
  const pieces = await splitter.splitText(normalizedText)
  return pieces
    .map(normalizeChunk)
    .filter((content) => content.length > 0)
    .map((content, index) => ({ index, content }))
}

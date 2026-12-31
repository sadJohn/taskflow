import { TASK_IMAGE_OBJECT_KEY_PREFIX } from '../schemas/task-image.js'

const FENCED_CODE_PATTERN = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|$(?![\s\S]))/gm
const INLINE_CODE_PATTERN = /`+[^`\n]*`+/g
const REFERENCE_DEFINITION_PATTERN = /^ {0,3}\[([^\]\n]+)\]:[ \t]*\S+/gm
const INLINE_IMAGE_PATTERN =
  /!\[(?:\\.|[^\]\\])*\]\(\s*(?:<[^>\n]*>|(?:[^\s()]|\([^\s()]*\))+)(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\)))?\s*\)/g
const FULL_REFERENCE_IMAGE_PATTERN = /!\[((?:\\.|[^\]\\])*)\]\[([^\]]*)\]/g
const SHORTCUT_REFERENCE_IMAGE_PATTERN = /!\[((?:\\.|[^\]\\])*)\](?![([])/g
const TASK_IMAGE_KEY_PREFIX_PATTERN = TASK_IMAGE_OBJECT_KEY_PREFIX.replace(
  /[.*+?^${}()|[\]\\]/g,
  '\\$&',
)
const TASK_IMAGE_KEY_PATTERN = new RegExp(
  `${TASK_IMAGE_KEY_PREFIX_PATTERN}\\/[^/\\s)"'<>]+\\/[A-Za-z0-9-]+\\.(?:png|jpg|webp)`,
  'g',
)

function stripCode(markdown: string): string {
  return markdown.replace(FENCED_CODE_PATTERN, '').replace(INLINE_CODE_PATTERN, '')
}

function normalizeLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().toLowerCase()
}

export function countMarkdownImages(markdown: string): number {
  const text = stripCode(markdown)
  const definitions = new Set<string>()
  for (const match of text.matchAll(REFERENCE_DEFINITION_PATTERN)) {
    const label = match[1]
    if (label) definitions.add(normalizeLabel(label))
  }

  let count = (text.match(INLINE_IMAGE_PATTERN) ?? []).length
  for (const match of text.matchAll(FULL_REFERENCE_IMAGE_PATTERN)) {
    const label = normalizeLabel(match[2] || match[1] || '')
    if (label !== '' && definitions.has(label)) count += 1
  }
  for (const match of text.matchAll(SHORTCUT_REFERENCE_IMAGE_PATTERN)) {
    const label = normalizeLabel(match[1] ?? '')
    if (label !== '' && definitions.has(label)) count += 1
  }
  return count
}

export function extractTaskImageObjectKeys(markdown: string): string[] {
  const keys = markdown.match(TASK_IMAGE_KEY_PATTERN) ?? []
  return [...new Set(keys)]
}

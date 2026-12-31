import {
  TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE,
  TASK_ATTACHMENT_FILENAME_MAX_LENGTH,
  type TaskAttachmentContentType,
} from '../schemas/task-attachment.js'

const CONTENT_TYPE_BY_EXTENSION = new Map<string, TaskAttachmentContentType>(
  Object.entries(TASK_ATTACHMENT_EXTENSION_BY_CONTENT_TYPE).map(([contentType, extension]) => [
    extension,
    contentType as TaskAttachmentContentType,
  ]),
)

/**
 * 按文件扩展名映射规范 MIME；浏览器上报的 file.type 不可信，统一在前后端使用该映射结果。
 * 后缀前必须至少有 1 个字符（拒绝 `.pdf` 这类仅后缀名称），非法类型返回 null。
 */
export function resolveTaskAttachmentContentType(
  fileName: string,
): TaskAttachmentContentType | null {
  const lastDot = fileName.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return null
  }
  const extension = fileName.slice(lastDot + 1).toLowerCase()
  return CONTENT_TYPE_BY_EXTENSION.get(extension) ?? null
}

function stripControlCharacters(value: string): string {
  let result = ''
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code >= 0x20 && code !== 0x7f) {
      result += char
    }
  }
  return result
}

/**
 * 仅用于展示与下载文件名：取 basename、移除控制字符、裁剪空白并限制长度，空名回退 attachment。
 * 原始文件名不得写入对象 key。
 */
export function sanitizeTaskAttachmentFileName(fileName: string): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? ''
  const cleaned = stripControlCharacters(baseName).trim()
  if (cleaned.length === 0) {
    return 'attachment'
  }
  return cleaned.slice(0, TASK_ATTACHMENT_FILENAME_MAX_LENGTH)
}

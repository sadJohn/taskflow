import { createHash } from 'node:crypto'

// 稳定键序序列化，保证对象属性顺序不同但语义相同的请求得到同一哈希
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    .join(',')}}`
}

export function hashIdempotencyRequest(request: unknown): string {
  return createHash('sha256').update(canonicalJson(request)).digest('hex')
}

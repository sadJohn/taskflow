/** 校验 IANA 时区名；不依赖 Intl.supportedValuesOf，以兼容 UTC 等常见别名 */
export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return true
  } catch {
    return false
  }
}

// 关键词按字面量匹配，转义 LIKE 通配符，避免用户输入的 % / _ 扩大匹配范围
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`)
}

import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const envPath = fileURLToPath(new URL('../../../../.env', import.meta.url))

export function resolveTestDatabaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl) {
    throw new Error('缺少 TEST_DATABASE_URL，请配置独立测试数据库（数据库名需以 _test 结尾）')
  }

  const name = new URL(rawUrl).pathname.replace(/^\//, '')
  if (!/^[a-z0-9_]+$/.test(name) || !name.endsWith('_test')) {
    throw new Error(`拒绝使用非测试数据库 "${name}"：TEST_DATABASE_URL 的数据库名必须以 _test 结尾`)
  }

  return rawUrl
}

export function getTestDatabaseUrl(): string {
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath)
  }
  return resolveTestDatabaseUrl(process.env.TEST_DATABASE_URL)
}

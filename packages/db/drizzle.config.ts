import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'drizzle-kit'

const envPath = fileURLToPath(new URL('../../.env', import.meta.url))

if (existsSync(envPath)) {
  process.loadEnvFile(envPath)
}

const url = process.env.DATABASE_URL

if (!url) {
  throw new Error('缺少 DATABASE_URL，请在环境变量中配置数据库连接地址。')
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url },
})

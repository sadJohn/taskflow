import './load-env.js'
import { z } from 'zod'
import { corsOriginsSchema } from './cors-origins.js'

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value

const optionalUrl = () => z.preprocess(emptyToUndefined, z.url().optional())
const optionalString = () => z.preprocess(emptyToUndefined, z.string().optional())

const forcePathStyleSchema = z
  .preprocess(emptyToUndefined, z.enum(['true', 'false']).default('true'))
  .transform((value) => value === 'true')

/**
 * 环境变量契约。应用启动即校验，缺失或类型错误直接抛错阻断启动，
 * 避免错误配置拖到运行期才暴露。
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.url(),
  // GitHub OAuth 可选：两者同时配置时才启用 GitHub 登录，不阻断未配置时的启动
  GITHUB_CLIENT_ID: optionalString(),
  GITHUB_CLIENT_SECRET: optionalString(),
  REDIS_URL: z.url().optional(),
  // 允许的跨域来源，逗号分隔；留空时开发环境放行所有、生产环境默认关闭跨域
  CORS_ORIGINS: corsOriginsSchema,
  // 对象存储均可选：未配置完整时 StorageService 降级为不可用，不阻断应用启动
  S3_ENDPOINT: optionalUrl(),
  S3_REGION: z.preprocess(emptyToUndefined, z.string().default('us-east-1')),
  S3_BUCKET: optionalString(),
  S3_ACCESS_KEY_ID: optionalString(),
  S3_SECRET_ACCESS_KEY: optionalString(),
  S3_FORCE_PATH_STYLE: forcePathStyleSchema,
  S3_PUBLIC_URL: optionalUrl(),
})

export type Env = z.infer<typeof envSchema>

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  const detail = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
  throw new Error(`环境变量校验失败: ${detail}`)
}

export const env: Env = parsed.data

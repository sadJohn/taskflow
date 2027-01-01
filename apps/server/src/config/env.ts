import './load-env.js'
import { AI_DEFAULT_CHAT_MODEL, AI_DEFAULT_EMBEDDING_MODEL } from '@repo/shared'
import { z } from 'zod'
import { adminEmailsSchema } from './admin-emails.js'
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
export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.url(),
    // 数据库连接池大小：max 为最大连接数，min 为空闲时保留的最小连接数
    DB_POOL_MAX: z.coerce.number().int().min(1).default(10),
    DB_POOL_MIN: z.coerce.number().int().min(0).default(0),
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
    // 私有桶：不开启公共读，对象仅通过短时预签名 URL 上传/下载（当前用于任务附件）；
    // 留空时附件能力降级为不可用，不影响头像与任务图片上传/清理
    S3_PRIVATE_BUCKET: optionalString(),
    // AI 与知识库：Google AI Key 留空时 AI 功能不可用，但不阻断应用启动
    GOOGLE_GENERATIVE_AI_API_KEY: optionalString(),
    // Google AI 出站代理：配置后模型请求经该 HTTP(S) 代理转发，留空时直连
    HTTPS_PROXY: optionalUrl(),
    AI_MODEL: z.preprocess(emptyToUndefined, z.string().min(1).default(AI_DEFAULT_CHAT_MODEL)),
    AI_EMBEDDING_MODEL: z.preprocess(
      emptyToUndefined,
      z.string().min(1).default(AI_DEFAULT_EMBEDDING_MODEL),
    ),
    // 管理员邮箱白名单，逗号分隔；留空时无管理员
    ADMIN_EMAILS: adminEmailsSchema,
  })
  .refine((env) => env.DB_POOL_MAX >= env.DB_POOL_MIN, {
    message: 'DB_POOL_MAX 不能小于 DB_POOL_MIN',
    path: ['DB_POOL_MAX'],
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

import { z } from 'zod'
import { paginationQuerySchema, sortOrderSchema } from './pagination.js'

export const PROJECT_STATUSES = ['active', 'archived'] as const
export const projectStatusSchema = z.enum(PROJECT_STATUSES)
export type ProjectStatus = z.infer<typeof projectStatusSchema>

export const PROJECT_ROLES = ['owner', 'member'] as const
export const projectRoleSchema = z.enum(PROJECT_ROLES)
export type ProjectRole = z.infer<typeof projectRoleSchema>

/** 项目列表按组织筛选时，传该值只返回不属于任何组织的个人项目 */
export const PERSONAL_ORGANIZATION_FILTER = 'personal'

export const PROJECT_NAME_MAX_LENGTH = 100
export const PROJECT_DESCRIPTION_MAX_LENGTH = 2000

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: projectStatusSchema,
  ownerId: z.string(),
  orgId: z.string().nullable(),
  role: projectRoleSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

/** 创建与更新共用的字段规则，避免两处重复维护（默认值只在创建时追加） */
const projectInputShape = {
  name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH),
  description: z.string().max(PROJECT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  status: projectStatusSchema,
} satisfies z.ZodRawShape

export const createProjectSchema = z.object(projectInputShape).extend({
  status: projectStatusSchema.default('active'),
  orgId: z.string().min(1).nullable().default(null),
})

export const updateProjectSchema = z
  .object(projectInputShape)
  .partial()
  .refine((value) => Object.keys(value).length > 0)

export const projectListQuerySchema = paginationQuerySchema.extend({
  status: projectStatusSchema.optional(),
  // 仅接受哨兵值 'personal'（个人项目筛选）或合法的组织 UUID，其余值在参数层即拒绝
  orgId: z.union([z.literal(PERSONAL_ORGANIZATION_FILTER), z.uuid()]).optional(),
  sortBy: z.enum(['createdAt', 'updatedAt']).default('createdAt'),
  sortOrder: sortOrderSchema.default('desc'),
})

export const projectMemberSchema = z.object({
  projectId: z.string(),
  userId: z.string(),
  email: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  role: projectRoleSchema,
  joinedAt: z.iso.datetime(),
})

export const addProjectMemberSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
})

export type ProjectDto = z.infer<typeof projectSchema>
/** 客户端可发送的创建请求体：带默认值的字段可省略 */
export type CreateProjectPayload = z.input<typeof createProjectSchema>
/** 服务端校验后的创建入参：默认值已填充，status 必有值 */
export type CreateProjectInput = z.output<typeof createProjectSchema>
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>
export type ProjectMemberDto = z.infer<typeof projectMemberSchema>
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>

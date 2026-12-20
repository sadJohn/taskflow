import { z } from 'zod'
import { paginationQuerySchema, sortOrderSchema } from './pagination.js'

export const PROJECT_STATUSES = ['active', 'archived'] as const
export const projectStatusSchema = z.enum(PROJECT_STATUSES)
export type ProjectStatus = z.infer<typeof projectStatusSchema>

export const PROJECT_ROLES = ['owner', 'member'] as const
export const projectRoleSchema = z.enum(PROJECT_ROLES)
export type ProjectRole = z.infer<typeof projectRoleSchema>

export const PROJECT_NAME_MAX_LENGTH = 100
export const PROJECT_DESCRIPTION_MAX_LENGTH = 2000

export const projectSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: projectStatusSchema,
  ownerId: z.string(),
  role: projectRoleSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
})

export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH),
  description: z.string().max(PROJECT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
  status: projectStatusSchema.default('active'),
})

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(PROJECT_NAME_MAX_LENGTH).optional(),
    description: z.string().max(PROJECT_DESCRIPTION_MAX_LENGTH).nullable().optional(),
    status: projectStatusSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0)

export const projectListQuerySchema = paginationQuerySchema.extend({
  status: projectStatusSchema.optional(),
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
export type CreateProjectInput = z.infer<typeof createProjectSchema>
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>
export type ProjectMemberDto = z.infer<typeof projectMemberSchema>
export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>

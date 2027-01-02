import {
  type CreateProjectPayload,
  createProjectSchema,
  PERSONAL_ORGANIZATION_FILTER,
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
  type ProjectDto,
  projectStatusSchema,
  type UpdateProjectInput,
  updateProjectSchema,
} from '@repo/shared'
import { z } from 'zod'

export const projectFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'projects.validation.nameRequired')
    .max(PROJECT_NAME_MAX_LENGTH, 'projects.validation.nameTooLong'),
  description: z
    .string()
    .max(PROJECT_DESCRIPTION_MAX_LENGTH, 'projects.validation.descriptionTooLong'),
  status: projectStatusSchema,
  orgId: z.string().min(1).default(PERSONAL_ORGANIZATION_FILTER),
})

export type ProjectFormValues = z.infer<typeof projectFormSchema>
/** 表单输入类型：orgId 带默认值，缺省时可省略 */
export type ProjectFormInput = z.input<typeof projectFormSchema>

export const emptyProjectFormValues: ProjectFormValues = {
  name: '',
  description: '',
  status: 'active',
  orgId: PERSONAL_ORGANIZATION_FILTER,
}

function normalizeDescription(value: string): string | null {
  return value.trim() === '' ? null : value
}

export function toCreateProjectInput(values: ProjectFormValues): CreateProjectPayload {
  return createProjectSchema.parse({
    name: values.name,
    description: normalizeDescription(values.description),
    status: values.status,
    orgId: values.orgId === PERSONAL_ORGANIZATION_FILTER ? null : values.orgId,
  })
}

export function toUpdateProjectInput(values: ProjectFormValues): UpdateProjectInput {
  return updateProjectSchema.parse({
    name: values.name,
    description: normalizeDescription(values.description),
    status: values.status,
  })
}

export function projectToFormValues(project: ProjectDto): ProjectFormValues {
  return {
    name: project.name,
    description: project.description ?? '',
    status: project.status,
    orgId: project.orgId ?? PERSONAL_ORGANIZATION_FILTER,
  }
}

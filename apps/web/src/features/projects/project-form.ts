import {
  type CreateProjectPayload,
  createProjectSchema,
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
})

export type ProjectFormValues = z.infer<typeof projectFormSchema>

export const emptyProjectFormValues: ProjectFormValues = {
  name: '',
  description: '',
  status: 'active',
}

function normalizeDescription(value: string): string | null {
  return value.trim() === '' ? null : value
}

export function toCreateProjectInput(values: ProjectFormValues): CreateProjectPayload {
  return createProjectSchema.parse({
    name: values.name,
    description: normalizeDescription(values.description),
    status: values.status,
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
  }
}

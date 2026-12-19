import { type AddProjectMemberInput, addProjectMemberSchema } from '@repo/shared'
import { z } from 'zod'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const projectMemberFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'projects.validation.emailInvalid')
    .max(254, 'projects.validation.emailInvalid')
    .regex(EMAIL_PATTERN, 'projects.validation.emailInvalid'),
})

export type ProjectMemberFormValues = z.infer<typeof projectMemberFormSchema>

export function toAddProjectMemberInput(values: ProjectMemberFormValues): AddProjectMemberInput {
  return addProjectMemberSchema.parse({ email: values.email })
}

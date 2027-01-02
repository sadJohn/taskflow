import {
  type CreateOrganizationInput,
  createOrganizationSchema,
  ORGANIZATION_DESCRIPTION_MAX_LENGTH,
  ORGANIZATION_NAME_MAX_LENGTH,
  type OrganizationDto,
  type UpdateOrganizationInput,
  updateOrganizationSchema,
} from '@repo/shared'
import { z } from 'zod'

export const organizationFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'organizations.validation.nameRequired')
    .max(ORGANIZATION_NAME_MAX_LENGTH, 'organizations.validation.nameTooLong'),
  description: z
    .string()
    .max(ORGANIZATION_DESCRIPTION_MAX_LENGTH, 'organizations.validation.descriptionTooLong'),
})

export type OrganizationFormValues = z.infer<typeof organizationFormSchema>

export const emptyOrganizationFormValues: OrganizationFormValues = {
  name: '',
  description: '',
}

function normalizeDescription(value: string): string | null {
  return value.trim() === '' ? null : value
}

export function toCreateOrganizationInput(values: OrganizationFormValues): CreateOrganizationInput {
  return createOrganizationSchema.parse({
    name: values.name,
    description: normalizeDescription(values.description),
  })
}

export function toUpdateOrganizationInput(values: OrganizationFormValues): UpdateOrganizationInput {
  return updateOrganizationSchema.parse({
    name: values.name,
    description: normalizeDescription(values.description),
  })
}

export function organizationToFormValues(organization: OrganizationDto): OrganizationFormValues {
  return {
    name: organization.name,
    description: organization.description ?? '',
  }
}

export function buildInvitationLink(origin: string, token: string): string {
  return `${origin}/invite/${token}`
}

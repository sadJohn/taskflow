import { USER_NAME_MAX_LENGTH } from '@repo/shared'
import { z } from 'zod'

export const profileFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'settings.profile.validation.name')
    .max(USER_NAME_MAX_LENGTH, 'settings.profile.validation.nameTooLong'),
})

export type ProfileFormValues = z.infer<typeof profileFormSchema>

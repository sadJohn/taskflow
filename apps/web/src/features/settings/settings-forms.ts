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

export const passwordFormSchema = z
  .object({
    currentPassword: z.string().min(1, 'settings.password.validation.currentRequired'),
    newPassword: z
      .string()
      .min(8, 'settings.password.validation.length')
      .max(128, 'settings.password.validation.length'),
    confirmPassword: z.string().min(1, 'settings.password.validation.confirmRequired'),
  })
  .superRefine((values, ctx) => {
    if (values.newPassword !== values.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'settings.password.validation.mismatch',
      })
    }
  })

export type PasswordFormValues = z.infer<typeof passwordFormSchema>

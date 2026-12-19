import { z } from 'zod'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const signInFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'auth.validation.email')
    .max(254, 'auth.validation.email')
    .regex(EMAIL_PATTERN, 'auth.validation.email'),
  password: z.string().min(1, 'auth.validation.password'),
})

export const signUpFormSchema = z.object({
  name: z.string().trim().min(1, 'auth.validation.name').max(100, 'auth.validation.name'),
  email: signInFormSchema.shape.email,
  password: z
    .string()
    .min(8, 'auth.validation.passwordLength')
    .max(128, 'auth.validation.passwordLength'),
})

export type SignInFormValues = z.infer<typeof signInFormSchema>
export type SignUpFormValues = z.infer<typeof signUpFormSchema>

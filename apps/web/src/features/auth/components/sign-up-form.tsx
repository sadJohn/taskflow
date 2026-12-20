import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSafeRedirect } from '@/hooks/use-safe-redirect'
import { toastError } from '@/lib/utils'
import { type SignUpFormValues, signUpFormSchema } from '../auth-forms'
import { useSignUp } from '../auth-hooks'
import { AuthField } from './auth-field'
import { AuthPageLayout } from './auth-page-layout'
import { GithubSignInButton } from './github-sign-in-button'

interface SignUpFormProps {
  redirectTo?: string
}

export function SignUpForm({ redirectTo }: SignUpFormProps) {
  const { t } = useTranslation()
  const safeRedirect = useSafeRedirect()
  const signUpMutation = useSignUp()
  const form = useForm<SignUpFormValues>({
    resolver: zodResolver(signUpFormSchema),
    defaultValues: { name: '', email: '', password: '' },
  })
  const isPending = form.formState.isSubmitting || signUpMutation.isPending

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await signUpMutation.mutateAsync(values)
      safeRedirect(redirectTo)
    } catch (error) {
      toastError(error)
    }
  })

  return (
    <AuthPageLayout
      title={t('auth.register.title')}
      description={t('auth.register.subtitle')}
      footer={
        <>
          <span>{t('auth.register.hasAccount')}</span>
          <Link
            to="/login"
            search={{ redirect: redirectTo }}
            className="font-medium text-foreground underline underline-offset-4"
          >
            {t('auth.register.goLogin')}
          </Link>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        <GithubSignInButton redirectTo={redirectTo} />
        <AuthField
          id="register-name"
          label={t('auth.fields.name')}
          autoComplete="name"
          registration={form.register('name')}
          error={form.formState.errors.name?.message}
        />
        <AuthField
          id="register-email"
          label={t('auth.fields.email')}
          type="email"
          autoComplete="email"
          registration={form.register('email')}
          error={form.formState.errors.email?.message}
        />
        <AuthField
          id="register-password"
          label={t('auth.fields.password')}
          type="password"
          autoComplete="new-password"
          registration={form.register('password')}
          error={form.formState.errors.password?.message}
        />
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          {t('auth.register.submit')}
        </Button>
      </form>
    </AuthPageLayout>
  )
}

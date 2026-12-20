import { zodResolver } from '@hookform/resolvers/zod'
import { Link } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSafeRedirect } from '@/hooks/use-safe-redirect'
import { toastError } from '@/lib/utils'
import { type SignInFormValues, signInFormSchema } from '../auth-forms'
import { useSignIn } from '../auth-hooks'
import { AuthField } from './auth-field'
import { AuthPageLayout } from './auth-page-layout'
import { GithubSignInButton } from './github-sign-in-button'

interface SignInFormProps {
  redirectTo?: string
  oauthError?: string
}

export function SignInForm({ redirectTo, oauthError }: SignInFormProps) {
  const { t } = useTranslation()
  const safeRedirect = useSafeRedirect()
  const signInMutation = useSignIn()
  const form = useForm<SignInFormValues>({
    resolver: zodResolver(signInFormSchema),
    defaultValues: { email: '', password: '' },
  })
  const isPending = form.formState.isSubmitting || signInMutation.isPending

  useEffect(() => {
    if (oauthError) {
      toastError('auth.error.oauthFailed')
    }
  }, [oauthError])

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await signInMutation.mutateAsync(values)
      safeRedirect(redirectTo)
    } catch (error) {
      toastError(error)
    }
  })

  return (
    <AuthPageLayout
      title={t('auth.login.title')}
      description={t('auth.login.subtitle')}
      footer={
        <>
          <span>{t('auth.login.noAccount')}</span>
          <Link
            to="/register"
            search={{ redirect: redirectTo }}
            className="font-medium text-foreground underline underline-offset-4"
          >
            {t('auth.login.goRegister')}
          </Link>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        <GithubSignInButton redirectTo={redirectTo} />
        <AuthField
          id="login-email"
          label={t('auth.fields.email')}
          type="email"
          autoComplete="email"
          registration={form.register('email')}
          error={form.formState.errors.email?.message}
        />
        <AuthField
          id="login-password"
          label={t('auth.fields.password')}
          type="password"
          autoComplete="current-password"
          registration={form.register('password')}
          error={form.formState.errors.password?.message}
        />
        <Button type="submit" className="w-full" disabled={isPending}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
          {t('auth.login.submit')}
        </Button>
      </form>
    </AuthPageLayout>
  )
}

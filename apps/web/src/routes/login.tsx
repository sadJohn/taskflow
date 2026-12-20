import { createFileRoute, redirect } from '@tanstack/react-router'
import { sessionQueryOptions } from '@/features/auth/auth-hooks'
import { SignInForm } from '@/features/auth/components/sign-in-form'

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; error?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    error: typeof search.error === 'string' ? search.error : undefined,
  }),
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query(sessionQueryOptions)
    if (user) {
      throw redirect({ to: '/tasks' })
    }
  },
  component: LoginPage,
})

function LoginPage() {
  const { redirect: redirectTo, error: oauthError } = Route.useSearch()
  return <SignInForm redirectTo={redirectTo} oauthError={oauthError} />
}

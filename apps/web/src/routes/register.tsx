import { createFileRoute, redirect } from '@tanstack/react-router'
import { sessionQueryOptions } from '@/features/auth/auth-hooks'
import { SignUpForm } from '@/features/auth/components/sign-up-form'

export const Route = createFileRoute('/register')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
  }),
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query(sessionQueryOptions)
    if (user) {
      throw redirect({ to: '/tasks' })
    }
  },
  component: RegisterPage,
})

function RegisterPage() {
  const { redirect: redirectTo } = Route.useSearch()
  return <SignUpForm redirectTo={redirectTo} />
}

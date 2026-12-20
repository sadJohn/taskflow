import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/app-shell'
import { sessionQueryOptions } from '@/features/auth/auth-hooks'
import { useNotificationRealtime } from '@/features/notifications/notification-realtime'

export const Route = createFileRoute('/_auth')({
  beforeLoad: async ({ context, location }) => {
    const user = await context.queryClient.query(sessionQueryOptions)
    if (!user) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
  },
  component: AuthLayout,
})

function AuthLayout() {
  useNotificationRealtime()
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  )
}

import { createFileRoute } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/app-shell'
import { SupportChat } from '@/features/ai/components/support-chat'

export const Route = createFileRoute('/support')({
  component: SupportPage,
})

function SupportPage() {
  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl space-y-3">
        <SupportChat />
      </div>
    </AppShell>
  )
}

import { createFileRoute, Link } from '@tanstack/react-router'
import { CalendarClock, ListTodo, Workflow } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AppShell } from '@/components/layout/app-shell'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/features/auth/auth-hooks'
import { DashboardPage } from '@/features/dashboard/dashboard-page'

export const Route = createFileRoute('/')({
  component: HomePage,
})

function HomePage() {
  const session = useSession()

  return (
    <AppShell>
      {session.isPending ? (
        <div className="flex justify-center py-16">
          <Skeleton className="h-8 w-40" />
        </div>
      ) : session.data ? (
        <DashboardPage />
      ) : (
        <WelcomePage />
      )}
    </AppShell>
  )
}

function WelcomePage() {
  const { t } = useTranslation()

  return (
    <>
      <section className="flex flex-col items-center gap-6 py-10 text-center sm:py-16">
        <h1 className="max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
          {t('welcome.title')}
        </h1>
        <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
          {t('welcome.subtitle')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link to="/register" className={buttonVariants({ size: 'lg' })}>
            {t('welcome.cta.register')}
          </Link>
          <Link to="/login" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
            {t('welcome.cta.login')}
          </Link>
          <Link to="/support" className={buttonVariants({ variant: 'outline', size: 'lg' })}>
            {t('welcome.cta.support')}
          </Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        <FeatureCard
          icon={<ListTodo className="size-5" />}
          title={t('welcome.features.plan.title')}
          description={t('welcome.features.plan.description')}
        />
        <FeatureCard
          icon={<Workflow className="size-5" />}
          title={t('welcome.features.focus.title')}
          description={t('welcome.features.focus.description')}
        />
        <FeatureCard
          icon={<CalendarClock className="size-5" />}
          title={t('welcome.features.deadline.title')}
          description={t('welcome.features.deadline.description')}
        />
      </section>
    </>
  )
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: ReactNode
  title: string
  description: string
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
          {icon}
        </div>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
    </Card>
  )
}

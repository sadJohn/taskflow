import type { ReactNode } from 'react'
import { AppHeader } from '@/components/layout/app-header'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface AuthPageLayoutProps {
  title: string
  description: string
  footer: ReactNode
  children: ReactNode
}

export function AuthPageLayout({ title, description, footer, children }: AuthPageLayoutProps) {
  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <AppHeader />
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent>{children}</CardContent>
          <CardFooter className="justify-center gap-1 text-sm text-muted-foreground">
            {footer}
          </CardFooter>
        </Card>
      </main>
    </div>
  )
}

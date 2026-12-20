import { Toaster } from 'sonner'
import { useTheme } from '@/hooks/use-theme'

export function AppToaster() {
  const { resolvedTheme } = useTheme()
  return <Toaster richColors theme={resolvedTheme} />
}

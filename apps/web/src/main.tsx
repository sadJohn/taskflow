import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { MotionConfig } from 'motion/react'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/i18n'
import '@/styles/index.css'
import { AppToaster } from '@/components/layout/app-toaster'
import { queryClient } from '@/lib/query-client'
import { router } from '@/router'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('缺少 #root 挂载节点')
}

createRoot(rootElement).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <AppToaster />
      </QueryClientProvider>
    </MotionConfig>
  </StrictMode>,
)

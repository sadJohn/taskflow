import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import '@/i18n'
import '@/styles/index.css'
import { queryClient } from '@/lib/query-client'
import { router } from '@/router'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('缺少 #root 挂载节点')
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster richColors />
    </QueryClientProvider>
  </StrictMode>,
)

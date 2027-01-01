import { createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { KnowledgeDocumentList } from '@/features/ai/components/knowledge-document-list'
import { KnowledgeUploadCard } from '@/features/ai/components/knowledge-upload-card'
import { sessionQueryOptions } from '@/features/auth/auth-hooks'

export const Route = createFileRoute('/_auth/admin/knowledge')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.query(sessionQueryOptions)
    if (!user?.isAdmin) throw redirect({ to: '/' })
  },
  component: AdminKnowledgePage,
})

function AdminKnowledgePage() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t('admin.knowledge.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('admin.knowledge.description')}</p>
      </div>
      <KnowledgeUploadCard />
      <KnowledgeDocumentList page={page} onPageChange={setPage} />
    </div>
  )
}

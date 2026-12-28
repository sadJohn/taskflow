import { AI_KNOWLEDGE_MAX_BYTES } from '@repo/shared'
import { Loader2, UploadCloud } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn, toastError, toastSuccess } from '@/lib/utils'
import { useUploadKnowledgeDocument } from '../ai-hooks'
import { formatFileSize, KNOWLEDGE_ACCEPT, validateKnowledgeFile } from '../knowledge-file'

export function KnowledgeUploadCard(): ReactNode {
  const { t } = useTranslation()
  const uploadMutation = useUploadKnowledgeDocument()
  const [title, setTitle] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)

  const isPending = uploadMutation.isPending

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    accept: KNOWLEDGE_ACCEPT,
    maxSize: AI_KNOWLEDGE_MAX_BYTES,
    multiple: false,
    disabled: isPending,
    onDropAccepted: (files) => {
      const file = files[0]
      if (!file) return
      const validationError = validateKnowledgeFile(file)
      if (validationError) {
        toastError(validationError)
        return
      }
      setSelectedFile(file)
    },
    onDropRejected: (rejections) => {
      const firstError = rejections[0]?.errors[0]
      toastError(
        firstError?.code === 'file-too-large'
          ? 'admin.knowledge.validation.size'
          : 'admin.knowledge.validation.type',
      )
    },
  })

  const handleSubmit = async () => {
    if (!selectedFile) return
    try {
      await uploadMutation.mutateAsync({
        file: selectedFile,
        title: title.trim() || undefined,
      })
      toastSuccess('admin.knowledge.upload.success')
      setTitle('')
      setSelectedFile(null)
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('admin.knowledge.upload.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2">
          <Label htmlFor="knowledge-upload-title">{t('admin.knowledge.upload.titleLabel')}</Label>
          <Input
            id="knowledge-upload-title"
            value={title}
            placeholder={t('admin.knowledge.upload.titlePlaceholder')}
            disabled={isPending}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div
          {...getRootProps()}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center transition-colors hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isDragActive && 'border-primary bg-accent/50',
            isPending && 'pointer-events-none opacity-60',
          )}
        >
          <input {...getInputProps()} />
          <UploadCloud className="size-8 text-muted-foreground" />
          <p className="text-sm font-medium">{t('admin.knowledge.upload.dropTitle')}</p>
          <p className="text-xs text-muted-foreground">{t('admin.knowledge.upload.dropHint')}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {selectedFile
              ? t('admin.knowledge.upload.selectedFile', {
                  name: selectedFile.name,
                  size: formatFileSize(selectedFile.size),
                })
              : null}
          </p>
          <Button
            className="min-w-32"
            disabled={!selectedFile || isPending}
            onClick={() => void handleSubmit()}
          >
            {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('admin.knowledge.upload.submit')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t('admin.knowledge.upload.hint')}</p>
      </CardContent>
    </Card>
  )
}

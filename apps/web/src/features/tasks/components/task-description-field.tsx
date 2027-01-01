import { countMarkdownImages, TASK_IMAGE_CONTENT_TYPES, TASK_IMAGE_MAX_COUNT } from '@repo/shared'
import { ImagePlus, Loader2 } from 'lucide-react'
import {
  type ChangeEvent,
  type ClipboardEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { MarkdownContent } from '@/components/markdown-content'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { TranslationKey } from '@/i18n'
import { cn, toastError } from '@/lib/utils'
import { hasDescription } from '../task-format'
import {
  getPastedImageFiles,
  insertMarkdownImage,
  taskImageAlt,
  validateTaskImageFile,
} from '../task-image'
import { uploadTaskImage } from '../task-image-api'

type DescriptionMode = 'edit' | 'preview'

export interface TaskDescriptionFieldProps {
  id: string
  name?: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  onUploadingChange?: (uploading: boolean) => void
  /** 不限制输入与预览区域的最大高度（页面布局使用） */
  unlimitedHeight?: boolean
  ref?: Ref<HTMLTextAreaElement>
}

const MODE_TABS: readonly { mode: DescriptionMode; labelKey: TranslationKey }[] = [
  { mode: 'edit', labelKey: 'tasks.form.descriptionEdit' },
  { mode: 'preview', labelKey: 'tasks.form.descriptionPreview' },
]

export function TaskDescriptionField({
  id,
  name,
  value,
  onChange,
  onBlur,
  onUploadingChange,
  unlimitedHeight = false,
  ref,
}: TaskDescriptionFieldProps): ReactNode {
  const { t } = useTranslation()
  const [mode, setMode] = useState<DescriptionMode>('edit')
  const [isUploading, setIsUploading] = useState(false)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const valueRef = useRef(value)
  valueRef.current = value
  const pendingCaretRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const onUploadingChangeRef = useRef(onUploadingChange)
  onUploadingChangeRef.current = onUploadingChange

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      onUploadingChangeRef.current?.(false)
    }
  }, [])

  const updateUploading = useCallback((uploading: boolean) => {
    setIsUploading(uploading)
    onUploadingChangeRef.current?.(uploading)
  }, [])

  const assignTextareaRef = useCallback(
    (node: HTMLTextAreaElement | null) => {
      textareaRef.current = node
      if (typeof ref === 'function') {
        ref(node)
      } else if (ref) {
        ref.current = node
      }
    },
    [ref],
  )

  useEffect(() => {
    if (isUploading) return
    const caret = pendingCaretRef.current
    if (caret === null || mode !== 'edit') return
    pendingCaretRef.current = null
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.focus()
    textarea.setSelectionRange(caret, caret)
  }, [isUploading, mode])

  const insertImageFiles = async (files: File[]): Promise<void> => {
    if (files.length === 0) return
    const textarea = textareaRef.current
    const initialValue = valueRef.current
    const start = textarea?.selectionStart ?? initialValue.length
    const end = textarea?.selectionEnd ?? initialValue.length
    let nextValue = initialValue
    let insertAt = { start, end }
    let inserted = false
    updateUploading(true)
    try {
      for (const file of files) {
        const validationError = validateTaskImageFile(file)
        if (validationError) {
          toastError(validationError)
          continue
        }
        if (countMarkdownImages(nextValue) >= TASK_IMAGE_MAX_COUNT) {
          toastError('tasks.form.imageLimitReached')
          break
        }
        try {
          const url = await uploadTaskImage(file)
          // 组件已卸载（弹窗关闭）时丢弃过期结果，避免覆盖新表单内容
          if (!mountedRef.current) return
          const insertion = insertMarkdownImage(
            nextValue,
            insertAt.start,
            insertAt.end,
            url,
            taskImageAlt(file.name),
          )
          nextValue = insertion.value
          insertAt = { start: insertion.caret, end: insertion.caret }
          inserted = true
          onChange(nextValue)
        } catch (error) {
          if (mountedRef.current) toastError(error)
        }
      }
    } finally {
      if (mountedRef.current) {
        if (inserted) pendingCaretRef.current = insertAt.end
        updateUploading(false)
      }
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.target
    const files = input.files ? Array.from(input.files) : []
    input.value = ''
    void insertImageFiles(files)
  }

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files = getPastedImageFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    void insertImageFiles(files)
  }

  const imageCount = countMarkdownImages(value)
  const limitReached = imageCount >= TASK_IMAGE_MAX_COUNT

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{t('tasks.form.description')}</Label>
        <div
          role="tablist"
          aria-label={t('tasks.form.description')}
          className="inline-flex rounded-md bg-muted p-0.5"
        >
          {MODE_TABS.map((tab) => (
            <button
              key={tab.mode}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.mode}`}
              aria-selected={mode === tab.mode}
              aria-controls={`${id}-panel-${tab.mode}`}
              onClick={() => setMode(tab.mode)}
              className={cn(
                'rounded-sm px-2 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                mode === tab.mode
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div
        id={`${id}-panel-edit`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-edit`}
        hidden={mode !== 'edit'}
        className="grid gap-2"
      >
        <div className="relative">
          <Textarea
            ref={assignTextareaRef}
            id={id}
            name={name}
            value={value}
            disabled={isUploading}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            onPaste={handlePaste}
            rows={8}
            className={cn('min-h-48 resize-y pb-11', !unlimitedHeight && 'max-h-[55vh]')}
            placeholder={t('tasks.form.descriptionPlaceholder')}
          />
          <div className="absolute right-2 bottom-2 flex items-center gap-2">
            <span className="rounded bg-background/80 px-1 text-xs text-muted-foreground">
              {imageCount}/{TASK_IMAGE_MAX_COUNT}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isUploading || limitReached}
              title={limitReached ? t('tasks.form.imageLimitReached') : undefined}
              onClick={() => fileInputRef.current?.click()}
            >
              {isUploading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImagePlus className="size-4" />
              )}
              {t(isUploading ? 'tasks.form.uploadingImage' : 'tasks.form.insertImage')}
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            multiple
            accept={TASK_IMAGE_CONTENT_TYPES.join(',')}
            onChange={handleFileChange}
          />
        </div>
      </div>

      {mode === 'preview' ? (
        <div
          id={`${id}-panel-preview`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-preview`}
          className={cn(
            'min-h-48 rounded-md border border-input bg-background px-3 py-2',
            !unlimitedHeight && 'max-h-[55vh] overflow-y-auto',
          )}
        >
          {hasDescription(value) ? (
            <MarkdownContent>{value}</MarkdownContent>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('tasks.form.descriptionPreviewEmpty')}
            </p>
          )}
        </div>
      ) : null}
    </div>
  )
}

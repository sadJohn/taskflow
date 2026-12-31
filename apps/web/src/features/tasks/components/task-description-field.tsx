import { type ReactNode, type Ref, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MarkdownContent } from '@/components/markdown-content'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { TranslationKey } from '@/i18n'
import { cn } from '@/lib/utils'
import { hasDescription } from '../task-format'

type DescriptionMode = 'edit' | 'preview'

export interface TaskDescriptionFieldProps {
  id: string
  name?: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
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
  ref,
}: TaskDescriptionFieldProps): ReactNode {
  const { t } = useTranslation()
  const [mode, setMode] = useState<DescriptionMode>('edit')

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
      >
        <Textarea
          ref={ref}
          id={id}
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
          rows={4}
          placeholder={t('tasks.form.descriptionPlaceholder')}
        />
      </div>

      {mode === 'preview' ? (
        <div
          id={`${id}-panel-preview`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-preview`}
          className="min-h-20 rounded-md border border-input bg-background px-3 py-2"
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

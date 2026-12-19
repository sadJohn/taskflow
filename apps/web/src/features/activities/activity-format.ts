import type { ActivityChange, ActivityChangeField, ActivityType } from '@repo/shared'
import type { TranslationKey } from '@/i18n'

export const ACTIVITY_TYPE_LABEL_KEYS: Record<ActivityType, TranslationKey> = {
  task_created: 'activities.type.task_created',
  task_updated: 'activities.type.task_updated',
  task_deleted: 'activities.type.task_deleted',
  comment_created: 'activities.type.comment_created',
}

export const ACTIVITY_FIELD_LABEL_KEYS: Record<ActivityChangeField, TranslationKey> = {
  title: 'activities.fields.title',
  description: 'activities.fields.description',
  status: 'activities.fields.status',
  priority: 'activities.fields.priority',
  dueAt: 'activities.fields.dueAt',
  projectId: 'activities.fields.projectId',
  assigneeId: 'activities.fields.assigneeId',
}

export function getChangedFieldLabelKeys(changes: ActivityChange[]): TranslationKey[] {
  const keys: TranslationKey[] = []
  const seen = new Set<ActivityChangeField>()
  for (const change of changes) {
    if (seen.has(change.field)) continue
    seen.add(change.field)
    keys.push(ACTIVITY_FIELD_LABEL_KEYS[change.field])
  }
  return keys
}

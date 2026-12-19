import { ACTIVITY_CHANGE_FIELDS, ACTIVITY_TYPES } from '@repo/shared'
import { expect, it } from 'vitest'
import {
  ACTIVITY_FIELD_LABEL_KEYS,
  ACTIVITY_TYPE_LABEL_KEYS,
  getChangedFieldLabelKeys,
} from '@/features/activities/activity-format'

it('活动类型与字段标签映射覆盖所有枚举值', () => {
  expect(Object.keys(ACTIVITY_TYPE_LABEL_KEYS).sort()).toEqual([...ACTIVITY_TYPES].sort())
  expect(Object.keys(ACTIVITY_FIELD_LABEL_KEYS).sort()).toEqual([...ACTIVITY_CHANGE_FIELDS].sort())
})

it('变更字段按出现顺序去重', () => {
  expect(
    getChangedFieldLabelKeys([
      { field: 'status', from: 'todo', to: 'in_progress' },
      { field: 'assigneeId', from: null, to: 'u2' },
      { field: 'status', from: 'in_progress', to: 'completed' },
    ]),
  ).toEqual(['activities.fields.status', 'activities.fields.assigneeId'])
})

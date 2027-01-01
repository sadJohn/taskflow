import type { TaskDto, TaskStatus } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { TranslationKey } from '@/i18n'
import { toastError, toastSuccess } from '@/lib/utils'
import { getAllowedStatusOptions } from '../task-form'
import { useUpdateTask } from '../task-hooks'

const STATUS_LABEL_KEYS: Record<TaskStatus, TranslationKey> = {
  todo: 'tasks.status.todo',
  in_progress: 'tasks.status.in_progress',
  completed: 'tasks.status.completed',
}

export function TaskStatusSelect({ task }: { task: TaskDto }) {
  const { t } = useTranslation()
  const mutation = useUpdateTask()
  const options = getAllowedStatusOptions(task.status)

  const handleChange = async (value: string) => {
    const next = options.find((status) => status === value)
    if (!next || next === task.status) return
    try {
      await mutation.mutateAsync({ id: task.id, input: { status: next } })
      toastSuccess('tasks.toast.statusUpdated')
    } catch (error) {
      // 不写入乐观值，服务端拒绝时界面状态保持不变
      toastError(error)
    }
  }

  return (
    <Select
      value={task.status}
      disabled={mutation.isPending}
      onValueChange={(value) => {
        void handleChange(value)
      }}
    >
      <SelectTrigger aria-label={t('tasks.detail.status')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((status) => (
          <SelectItem key={status} value={status}>
            {t(STATUS_LABEL_KEYS[status])}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

import type { TaskDto } from '@repo/shared'
import { useTranslation } from 'react-i18next'
import { Select } from '@/components/ui/select'
import { useProjectMembers } from '@/features/projects/project-hooks'
import { toastError, toastSuccess } from '@/lib/utils'
import { useUpdateTask } from '../task-hooks'

export function TaskAssigneeSelect({ task }: { task: TaskDto }) {
  const { t } = useTranslation()
  const mutation = useUpdateTask()
  const membersQuery = useProjectMembers(task.projectId)

  if (task.projectId === null) {
    return <span className="text-sm text-muted-foreground">{t('tasks.detail.personalTask')}</span>
  }

  const members = membersQuery.data ?? []

  const handleChange = async (value: string) => {
    if (value === (task.assigneeId ?? '')) return
    try {
      // 选择器空字符串表示未分配，提交时转换为 null 以匹配后端可空契约
      await mutation.mutateAsync({ id: task.id, input: { assigneeId: value || null } })
      toastSuccess('tasks.toast.assigneeUpdated')
    } catch (error) {
      // 不写入乐观值，失败时界面保持原负责人
      toastError(error)
    }
  }

  return (
    <Select
      value={task.assigneeId ?? ''}
      disabled={mutation.isPending || membersQuery.isPending}
      aria-label={t('tasks.detail.assignee')}
      onChange={(event) => {
        void handleChange(event.target.value)
      }}
    >
      <option value="">{t('tasks.form.unassigned')}</option>
      {members.map((member) => (
        <option key={member.userId} value={member.userId}>
          {member.name}
        </option>
      ))}
    </Select>
  )
}

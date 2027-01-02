import {
  TASK_DUE_SCOPES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskDueScope,
  type TaskListQuery,
  type TaskPriority,
  type TaskStatus,
} from '@repo/shared'
import { RotateCcw, Search } from 'lucide-react'
import { type SubmitEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  SELECT_EMPTY_VALUE,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { resolveBrowserTimezone } from '@/features/dashboard/dashboard-format'
import type { TranslationKey } from '@/i18n'
import { DEFAULT_TASK_LIST_QUERY } from '../task-query'

type TaskSortBy = TaskListQuery['sortBy']
type TaskSortOrder = TaskListQuery['sortOrder']

const SORT_BY_OPTIONS: TaskSortBy[] = ['createdAt', 'updatedAt', 'dueAt']
const SORT_ORDER_OPTIONS: TaskSortOrder[] = ['desc', 'asc']
const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const

const STATUS_LABEL_KEYS: Record<TaskStatus, TranslationKey> = {
  todo: 'tasks.status.todo',
  in_progress: 'tasks.status.in_progress',
  completed: 'tasks.status.completed',
}

const PRIORITY_LABEL_KEYS: Record<TaskPriority, TranslationKey> = {
  low: 'tasks.priority.low',
  medium: 'tasks.priority.medium',
  high: 'tasks.priority.high',
  urgent: 'tasks.priority.urgent',
}

const DUE_SCOPE_LABEL_KEYS: Record<TaskDueScope, TranslationKey> = {
  overdue: 'tasks.dueScope.overdue',
  due_soon: 'tasks.dueScope.due_soon',
}

const SORT_BY_LABEL_KEYS: Record<TaskSortBy, TranslationKey> = {
  createdAt: 'tasks.sort.createdAt',
  updatedAt: 'tasks.sort.updatedAt',
  dueAt: 'tasks.sort.dueAt',
}

const SORT_ORDER_LABEL_KEYS: Record<TaskSortOrder, TranslationKey> = {
  desc: 'tasks.sortOrder.desc',
  asc: 'tasks.sortOrder.asc',
}

interface TaskFiltersProps {
  query: TaskListQuery
  onChange: (patch: Partial<TaskListQuery>) => void
}

export function TaskFilters({ query, onChange }: TaskFiltersProps) {
  const { t } = useTranslation()
  const [qInput, setQInput] = useState(query.q ?? '')

  useEffect(() => {
    setQInput(query.q ?? '')
  }, [query.q])

  const handleSearchSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    onChange({ q: qInput.trim() || undefined, page: 1 })
  }

  const handleStatusChange = (value: string) => {
    const status = TASK_STATUSES.find((item) => item === value)
    onChange({ status, page: 1 })
  }

  const handlePriorityChange = (value: string) => {
    const priority = TASK_PRIORITIES.find((item) => item === value)
    onChange({ priority, page: 1 })
  }

  const handleDueScopeChange = (value: string) => {
    const dueScope = TASK_DUE_SCOPES.find((item) => item === value)
    // 「7 天内到期」按自然日计算，需要携带浏览器时区才能与仪表盘统计口径一致
    onChange({
      dueScope,
      timezone: dueScope === 'due_soon' ? resolveBrowserTimezone() : undefined,
      page: 1,
    })
  }

  const handleSortByChange = (value: string) => {
    const sortBy = SORT_BY_OPTIONS.find((item) => item === value)
    if (sortBy) onChange({ sortBy, page: 1 })
  }

  const handleSortOrderChange = (value: string) => {
    const sortOrder = SORT_ORDER_OPTIONS.find((item) => item === value)
    if (sortOrder) onChange({ sortOrder, page: 1 })
  }

  const handlePageSizeChange = (value: string) => {
    const pageSize = PAGE_SIZE_OPTIONS.find((item) => String(item) === value)
    if (pageSize) onChange({ pageSize, page: 1 })
  }

  const handleReset = () => {
    setQInput('')
    onChange({
      ...DEFAULT_TASK_LIST_QUERY,
      status: undefined,
      priority: undefined,
      q: undefined,
      dueScope: undefined,
      timezone: undefined,
    })
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      <form onSubmit={handleSearchSubmit} className="grid min-w-0 gap-1.5 sm:flex-1 sm:basis-56">
        <Label htmlFor="task-search">{t('tasks.search.placeholder')}</Label>
        <div className="flex gap-2">
          <Input
            id="task-search"
            value={qInput}
            onChange={(event) => setQInput(event.target.value)}
            placeholder={t('tasks.search.placeholder')}
            aria-label={t('tasks.search.placeholder')}
            className="min-w-0"
          />
          <Button type="submit" className="shrink-0">
            <Search className="size-4" />
            {t('tasks.search.submit')}
          </Button>
        </div>
      </form>

      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="task-status-filter">{t('tasks.filters.status')}</Label>
        <Select value={query.status ?? SELECT_EMPTY_VALUE} onValueChange={handleStatusChange}>
          <SelectTrigger id="task-status-filter" aria-label={t('tasks.filters.status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SELECT_EMPTY_VALUE}>{t('tasks.filters.allStatuses')}</SelectItem>
            {TASK_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(STATUS_LABEL_KEYS[status])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="task-priority-filter">{t('tasks.filters.priority')}</Label>
        <Select value={query.priority ?? SELECT_EMPTY_VALUE} onValueChange={handlePriorityChange}>
          <SelectTrigger id="task-priority-filter" aria-label={t('tasks.filters.priority')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SELECT_EMPTY_VALUE}>{t('tasks.filters.allPriorities')}</SelectItem>
            {TASK_PRIORITIES.map((priority) => (
              <SelectItem key={priority} value={priority}>
                {t(PRIORITY_LABEL_KEYS[priority])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-40">
        <Label htmlFor="task-due-scope-filter">{t('tasks.filters.dueScope')}</Label>
        <Select value={query.dueScope ?? SELECT_EMPTY_VALUE} onValueChange={handleDueScopeChange}>
          <SelectTrigger id="task-due-scope-filter" aria-label={t('tasks.filters.dueScope')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SELECT_EMPTY_VALUE}>{t('tasks.filters.allDueScopes')}</SelectItem>
            {TASK_DUE_SCOPES.map((dueScope) => (
              <SelectItem key={dueScope} value={dueScope}>
                {t(DUE_SCOPE_LABEL_KEYS[dueScope])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="task-sort-by-filter">{t('tasks.filters.sortBy')}</Label>
        <Select value={query.sortBy} onValueChange={handleSortByChange}>
          <SelectTrigger id="task-sort-by-filter" aria-label={t('tasks.filters.sortBy')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_BY_OPTIONS.map((sortBy) => (
              <SelectItem key={sortBy} value={sortBy}>
                {t(SORT_BY_LABEL_KEYS[sortBy])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-32">
        <Label htmlFor="task-sort-order-filter">{t('tasks.filters.sortOrder')}</Label>
        <Select value={query.sortOrder} onValueChange={handleSortOrderChange}>
          <SelectTrigger id="task-sort-order-filter" aria-label={t('tasks.filters.sortOrder')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_ORDER_OPTIONS.map((sortOrder) => (
              <SelectItem key={sortOrder} value={sortOrder}>
                {t(SORT_ORDER_LABEL_KEYS[sortOrder])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-28">
        <Label htmlFor="task-page-size-filter">{t('tasks.filters.pageSize')}</Label>
        <Select value={String(query.pageSize)} onValueChange={handlePageSizeChange}>
          <SelectTrigger id="task-page-size-filter" aria-label={t('tasks.filters.pageSize')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PAGE_SIZE_OPTIONS.map((pageSize) => (
              <SelectItem key={pageSize} value={String(pageSize)}>
                {pageSize}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Button type="button" variant="ghost" onClick={handleReset}>
        <RotateCcw className="size-4" />
        {t('tasks.filters.reset')}
      </Button>
    </div>
  )
}

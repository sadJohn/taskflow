import { PROJECT_STATUSES, type ProjectListQuery, type ProjectStatus } from '@repo/shared'
import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import type { TranslationKey } from '@/i18n'
import { DEFAULT_PROJECT_LIST_QUERY } from '../project-query'

type ProjectSortBy = ProjectListQuery['sortBy']
type ProjectSortOrder = ProjectListQuery['sortOrder']

const SORT_BY_OPTIONS: ProjectSortBy[] = ['createdAt', 'updatedAt']
const SORT_ORDER_OPTIONS: ProjectSortOrder[] = ['desc', 'asc']
const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const

const STATUS_LABEL_KEYS: Record<ProjectStatus, TranslationKey> = {
  active: 'projects.status.active',
  archived: 'projects.status.archived',
}

const SORT_BY_LABEL_KEYS: Record<ProjectSortBy, TranslationKey> = {
  createdAt: 'projects.sort.createdAt',
  updatedAt: 'projects.sort.updatedAt',
}

const SORT_ORDER_LABEL_KEYS: Record<ProjectSortOrder, TranslationKey> = {
  desc: 'projects.sortOrder.desc',
  asc: 'projects.sortOrder.asc',
}

interface ProjectFiltersProps {
  query: ProjectListQuery
  onChange: (patch: Partial<ProjectListQuery>) => void
  isFetching?: boolean
}

export function ProjectFilters({ query, onChange, isFetching = false }: ProjectFiltersProps) {
  const { t } = useTranslation()

  const handleStatusChange = (value: string) => {
    const status = PROJECT_STATUSES.find((item) => item === value)
    onChange({ status, page: 1 })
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
    onChange({
      ...DEFAULT_PROJECT_LIST_QUERY,
      status: undefined,
    })
  }

  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
      aria-busy={isFetching}
    >
      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="project-status-filter">{t('projects.filters.status')}</Label>
        <Select
          id="project-status-filter"
          aria-label={t('projects.filters.status')}
          value={query.status ?? ''}
          onChange={(event) => handleStatusChange(event.target.value)}
        >
          <option value="">{t('projects.filters.allStatuses')}</option>
          {PROJECT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(STATUS_LABEL_KEYS[status])}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="project-sort-by-filter">{t('projects.filters.sortBy')}</Label>
        <Select
          id="project-sort-by-filter"
          aria-label={t('projects.filters.sortBy')}
          value={query.sortBy}
          onChange={(event) => handleSortByChange(event.target.value)}
        >
          {SORT_BY_OPTIONS.map((sortBy) => (
            <option key={sortBy} value={sortBy}>
              {t(SORT_BY_LABEL_KEYS[sortBy])}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-32">
        <Label htmlFor="project-sort-order-filter">{t('projects.filters.sortOrder')}</Label>
        <Select
          id="project-sort-order-filter"
          aria-label={t('projects.filters.sortOrder')}
          value={query.sortOrder}
          onChange={(event) => handleSortOrderChange(event.target.value)}
        >
          {SORT_ORDER_OPTIONS.map((sortOrder) => (
            <option key={sortOrder} value={sortOrder}>
              {t(SORT_ORDER_LABEL_KEYS[sortOrder])}
            </option>
          ))}
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-28">
        <Label htmlFor="project-page-size-filter">{t('projects.filters.pageSize')}</Label>
        <Select
          id="project-page-size-filter"
          aria-label={t('projects.filters.pageSize')}
          value={String(query.pageSize)}
          onChange={(event) => handlePageSizeChange(event.target.value)}
        >
          {PAGE_SIZE_OPTIONS.map((pageSize) => (
            <option key={pageSize} value={pageSize}>
              {pageSize}
            </option>
          ))}
        </Select>
      </div>

      <Button type="button" variant="ghost" onClick={handleReset}>
        <RotateCcw className="size-4" />
        {t('projects.filters.reset')}
      </Button>
    </div>
  )
}

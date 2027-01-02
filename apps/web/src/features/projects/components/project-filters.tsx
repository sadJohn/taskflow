import {
  type OrganizationDto,
  PERSONAL_ORGANIZATION_FILTER,
  PROJECT_STATUSES,
  type ProjectListQuery,
  type ProjectStatus,
} from '@repo/shared'
import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  SELECT_EMPTY_VALUE,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { TranslationKey } from '@/i18n'
import { DEFAULT_PROJECT_LIST_QUERY } from '../project-query'

type ProjectSortBy = ProjectListQuery['sortBy']
type ProjectSortOrder = ProjectListQuery['sortOrder']

const SORT_BY_OPTIONS: ProjectSortBy[] = ['createdAt', 'updatedAt']
const SORT_ORDER_OPTIONS: ProjectSortOrder[] = ['desc', 'asc']
const PAGE_SIZE_OPTIONS = [5, 10, 20, 50] as const
const ALL_SPACES_VALUE = 'all'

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
  organizations: OrganizationDto[]
  isFetching?: boolean
}

export function ProjectFilters({
  query,
  onChange,
  organizations,
  isFetching = false,
}: ProjectFiltersProps) {
  const { t } = useTranslation()

  const handleStatusChange = (value: string) => {
    const status = PROJECT_STATUSES.find((item) => item === value)
    onChange({ status, page: 1 })
  }

  const handleSpaceChange = (value: string) => {
    onChange({
      orgId: value === ALL_SPACES_VALUE ? undefined : value,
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
    onChange({
      ...DEFAULT_PROJECT_LIST_QUERY,
      status: undefined,
      orgId: undefined,
    })
  }

  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
      aria-busy={isFetching}
    >
      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="project-status-filter">{t('projects.filters.status')}</Label>
        <Select value={query.status ?? SELECT_EMPTY_VALUE} onValueChange={handleStatusChange}>
          <SelectTrigger id="project-status-filter" aria-label={t('projects.filters.status')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SELECT_EMPTY_VALUE}>{t('projects.filters.allStatuses')}</SelectItem>
            {PROJECT_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {t(STATUS_LABEL_KEYS[status])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-44">
        <Label htmlFor="project-space-filter">{t('projects.filters.space')}</Label>
        <Select value={query.orgId ?? ALL_SPACES_VALUE} onValueChange={handleSpaceChange}>
          <SelectTrigger id="project-space-filter" aria-label={t('projects.filters.space')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_SPACES_VALUE}>{t('projects.space.all')}</SelectItem>
            <SelectItem value={PERSONAL_ORGANIZATION_FILTER}>
              {t('projects.space.personal')}
            </SelectItem>
            {organizations.map((organization) => (
              <SelectItem key={organization.id} value={organization.id}>
                {organization.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-1.5 sm:w-36">
        <Label htmlFor="project-sort-by-filter">{t('projects.filters.sortBy')}</Label>
        <Select value={query.sortBy} onValueChange={handleSortByChange}>
          <SelectTrigger id="project-sort-by-filter" aria-label={t('projects.filters.sortBy')}>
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
        <Label htmlFor="project-sort-order-filter">{t('projects.filters.sortOrder')}</Label>
        <Select value={query.sortOrder} onValueChange={handleSortOrderChange}>
          <SelectTrigger
            id="project-sort-order-filter"
            aria-label={t('projects.filters.sortOrder')}
          >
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
        <Label htmlFor="project-page-size-filter">{t('projects.filters.pageSize')}</Label>
        <Select value={String(query.pageSize)} onValueChange={handlePageSizeChange}>
          <SelectTrigger id="project-page-size-filter" aria-label={t('projects.filters.pageSize')}>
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
        {t('projects.filters.reset')}
      </Button>
    </div>
  )
}

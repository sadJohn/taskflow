import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROJECT_LIST_QUERY,
  parseProjectListSearch,
} from '@/features/projects/project-query'

describe('parseProjectListSearch', () => {
  it('解析 URL 查询参数并强制转换分页数字，缺省补默认排序与每页 5 条', () => {
    expect(
      parseProjectListSearch({
        page: '2',
        status: 'active',
        sortBy: 'updatedAt',
      }),
    ).toEqual({
      page: 2,
      pageSize: 5,
      status: 'active',
      sortBy: 'updatedAt',
      sortOrder: 'desc',
    })
  })

  it('非法查询参数回退默认值', () => {
    expect(parseProjectListSearch({ status: 'done', sortBy: 'name' })).toEqual(
      DEFAULT_PROJECT_LIST_QUERY,
    )
  })

  it('解析空间筛选：保留 personal 与合法组织 UUID，非法值回退默认', () => {
    const orgId = '01952850-1c1a-7cc9-9d84-e3a1f42c8101'
    expect(parseProjectListSearch({ orgId: 'personal' })).toEqual({
      ...DEFAULT_PROJECT_LIST_QUERY,
      orgId: 'personal',
    })
    expect(parseProjectListSearch({ orgId }).orgId).toBe(orgId)
    expect(parseProjectListSearch({ orgId: 'office' })).toEqual(DEFAULT_PROJECT_LIST_QUERY)
    expect(parseProjectListSearch({ orgId: '' })).toEqual(DEFAULT_PROJECT_LIST_QUERY)
  })
})

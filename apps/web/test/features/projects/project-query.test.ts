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
})

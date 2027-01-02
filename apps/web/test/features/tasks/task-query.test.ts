import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TASK_LIST_QUERY,
  isSameTaskListQuery,
  parseTaskListSearch,
} from '@/features/tasks/task-query'

describe('parseTaskListSearch', () => {
  it('解析 URL 查询参数并强制转换分页数字，补默认排序', () => {
    expect(
      parseTaskListSearch({
        page: '2',
        pageSize: '10',
        status: 'todo',
        q: ' 关键词 ',
        sortBy: 'dueAt',
      }),
    ).toEqual({
      page: 2,
      pageSize: 10,
      status: 'todo',
      q: '关键词',
      sortBy: 'dueAt',
      sortOrder: 'desc',
    })
  })

  it('保留 projectId 筛选参数，默认查询不含 projectId', () => {
    expect(
      parseTaskListSearch({
        page: '1',
        pageSize: '5',
        projectId: 'p1',
        sortBy: 'createdAt',
        sortOrder: 'desc',
      }),
    ).toMatchObject({ page: 1, pageSize: 5, projectId: 'p1' })
    expect(DEFAULT_TASK_LIST_QUERY).not.toHaveProperty('projectId')
  })

  it('非法查询参数回退默认值', () => {
    expect(parseTaskListSearch({ status: 'done', sortBy: 'title' })).toEqual(
      DEFAULT_TASK_LIST_QUERY,
    )
  })
})

describe('isSameTaskListQuery', () => {
  it('比较全部查询条件以判断是否需要重新跳转或刷新', () => {
    const base = parseTaskListSearch({ page: 1, pageSize: 5, q: '关键词' })
    expect(isSameTaskListQuery(base, { ...base })).toBe(true)
    expect(isSameTaskListQuery(base, { ...base, q: '其他' })).toBe(false)
    expect(isSameTaskListQuery(base, { ...base, page: 2 })).toBe(false)
    expect(isSameTaskListQuery(base, { ...base, projectId: 'p1' })).toBe(false)
    expect(isSameTaskListQuery(base, { ...base, dueScope: 'overdue' })).toBe(false)
    expect(isSameTaskListQuery(base, { ...base, timezone: 'Asia/Shanghai' })).toBe(false)
  })
})

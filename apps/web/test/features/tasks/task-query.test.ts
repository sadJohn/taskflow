import { describe, expect, it } from 'vitest'
import { DEFAULT_TASK_LIST_QUERY, parseTaskListSearch } from '@/features/tasks/task-query'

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

  it('非法查询参数回退默认值', () => {
    expect(parseTaskListSearch({ status: 'done', sortBy: 'title' })).toEqual(
      DEFAULT_TASK_LIST_QUERY,
    )
  })
})

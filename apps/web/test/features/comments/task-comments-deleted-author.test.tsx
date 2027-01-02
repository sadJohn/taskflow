import type { CommentDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeLanguage } from '@/i18n'

const useTaskCommentsMock = vi.hoisted(() => vi.fn())
const createCommentMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/comments/comment-hooks', () => ({
  useTaskComments: useTaskCommentsMock,
  useCreateComment: () => ({ mutateAsync: createCommentMock, isPending: false }),
}))

const { TaskComments } = await import('@/features/comments/components/task-comments')

const deletedAuthorComment: CommentDto = {
  id: 'c1',
  taskId: 't1',
  authorId: null,
  authorName: null,
  authorImageUrl: null,
  content: '历史评论',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
}

function mockComments(items: CommentDto[]) {
  useTaskCommentsMock.mockReturnValue({
    data: { pages: [{ items, nextCursor: null }] },
    isPending: false,
    isError: false,
    error: null,
    hasNextPage: false,
    isFetchNextPageError: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  })
}

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  useTaskCommentsMock.mockReset()
  createCommentMock.mockReset()
  mockComments([deletedAuthorComment])
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe('TaskComments 已注销作者', () => {
  it('authorId / authorName 为 null 时显示已注销用户且不抛错', async () => {
    await act(async () => {
      root.render(<TaskComments taskId="t1" />)
    })

    expect(container.textContent).toContain('已注销用户')
    expect(container.textContent).toContain('历史评论')
    expect(container.querySelector('img')).toBeNull()
  })

  it('英文语言包下显示 Deleted user', async () => {
    await changeLanguage('en-US')
    await act(async () => {
      root.render(<TaskComments taskId="t1" />)
    })

    expect(container.textContent).toContain('Deleted user')
    expect(container.textContent).toContain('历史评论')
  })
})

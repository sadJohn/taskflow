import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { activityKeys } from '@/features/activities/activity-hooks'
import { commentKeys, useCreateComment } from '@/features/comments/comment-hooks'

vi.mock('@/features/comments/comment-api', () => ({ createTaskComment: vi.fn() }))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

function CommentSubmit({ onMutate }: { onMutate: () => void }) {
  const mutation = useCreateComment('t1')
  return (
    <button
      type="button"
      onClick={() => {
        onMutate()
        void mutation.mutateAsync({ content: '新评论' })
      }}
    />
  )
}

describe('useCreateComment', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('成功后重置已加载的评论分页并刷新活动流', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    const resetSpy = vi.spyOn(queryClient, 'resetQueries').mockResolvedValue(undefined)
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined)
    const container = document.createElement('div')
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <CommentSubmit onMutate={() => {}} />
          </QueryClientProvider>,
        )
      })
      await act(async () => {
        container.querySelector('button')?.click()
      })
      expect(resetSpy).toHaveBeenCalledWith({ queryKey: commentKeys.taskLists('t1') })
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: activityKeys.all })
    } finally {
      await act(async () => {
        root.unmount()
      })
    }
  })
})

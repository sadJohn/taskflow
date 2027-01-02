import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DelayedSkeleton } from '@/components/ui/skeleton'

let container: HTMLDivElement
let root: Root

function renderPending(pending: boolean) {
  return (
    <DelayedSkeleton pending={pending} delay={200}>
      <div data-testid="skeleton-content">骨架</div>
    </DelayedSkeleton>
  )
}

beforeEach(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
  vi.useRealTimers()
})

describe('DelayedSkeleton', () => {
  it('加载未超过阈值时保留占位但不可见，超过阈值后显示骨架', async () => {
    await act(async () => {
      root.render(renderPending(true))
    })

    const placeholder = container.querySelector('[aria-hidden="true"]')
    expect(placeholder).not.toBeNull()
    expect(placeholder?.className).toContain('invisible')
    expect(container.querySelector('[data-testid="skeleton-content"]')).not.toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(199)
    })
    expect(container.querySelector('[aria-hidden="true"]')?.className).toContain('invisible')

    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(container.querySelector('[aria-hidden="false"]')?.className).not.toContain('invisible')
  })

  it('短加载在数据返回时立即卸载骨架，不会出现一闪而过', async () => {
    await act(async () => {
      root.render(renderPending(true))
    })

    await act(async () => {
      vi.advanceTimersByTime(100)
      root.render(renderPending(false))
    })

    expect(container.querySelector('[data-testid="skeleton-content"]')).toBeNull()

    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector('[data-testid="skeleton-content"]')).toBeNull()
  })

  it('骨架已显示后 pending 结束会立即卸载，不残留占位', async () => {
    await act(async () => {
      root.render(renderPending(true))
    })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector('[aria-hidden="false"]')).not.toBeNull()

    await act(async () => {
      root.render(renderPending(false))
    })
    expect(container.textContent).toBe('')
  })
})

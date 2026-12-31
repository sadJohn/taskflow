import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changeLanguage } from '@/i18n'

const uploadTaskImageMock = vi.hoisted(() => vi.fn())
vi.mock('@/features/tasks/task-image-api', () => ({ uploadTaskImage: uploadTaskImageMock }))
vi.mock('@/features/tasks/task-hooks', () => ({
  useCreateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))
vi.mock('@/features/projects/project-hooks', () => ({
  useProjectList: () => ({ data: undefined }),
  useProjectMembers: () => ({ data: [] }),
}))
vi.mock('@/features/projects/project-query', () => ({ PROJECT_OPTIONS_QUERY: {} }))
vi.mock('@/components/user-select', () => ({ UserSelect: () => null }))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({
    children,
    onOpenChange,
  }: {
    children: ReactNode
    onOpenChange?: (open: boolean) => void
  }) => (
    <div>
      {children}
      <button type="button" data-testid="attempt-close" onClick={() => onOpenChange?.(false)} />
    </div>
  ),
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogClose: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const { TaskFormDialog } = await import('@/features/tasks/components/task-form-dialog')

let container: HTMLDivElement
let root: Root

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  uploadTaskImageMock.mockReset()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => {
    root.unmount()
  })
  container.remove()
})

describe('TaskFormDialog 上传图片', () => {
  it('图片上传中禁用提交且阻止关闭弹窗，完成后恢复', async () => {
    let resolveUpload: (url: string) => void = () => {}
    uploadTaskImageMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveUpload = resolve
        }),
    )
    const onOpenChange = vi.fn()
    await act(async () => {
      root.render(<TaskFormDialog open onOpenChange={onOpenChange} />)
    })
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('file input not found')
    Object.defineProperty(input, 'files', {
      value: [new File([new Uint8Array(1)], 'a.png', { type: 'image/png' })],
      configurable: true,
    })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="attempt-close"]')?.click()
    })
    expect(onOpenChange).not.toHaveBeenCalled()

    await act(async () => {
      resolveUpload('https://media.test/task-images/u1/a.png')
    })

    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(
      false,
    )
    expect(container.querySelector('textarea')?.value).toContain(
      '![a](https://media.test/task-images/u1/a.png)',
    )
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="attempt-close"]')?.click()
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

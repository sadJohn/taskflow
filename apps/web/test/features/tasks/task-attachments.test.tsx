import type { TaskAttachmentDto } from '@repo/shared'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskAttachmentsSection } from '@/features/tasks/components/task-attachments'
import { changeLanguage } from '@/i18n'

const listMock = vi.hoisted(() => vi.fn())
const uploadMutateAsyncMock = vi.hoisted(() => vi.fn())
const deleteMutateAsyncMock = vi.hoisted(() => vi.fn())
const downloadUrlMock = vi.hoisted(() => vi.fn())
const toastErrorMock = vi.hoisted(() => vi.fn())
const toastSuccessMock = vi.hoisted(() => vi.fn())

vi.mock('@/features/tasks/task-attachment-hooks', () => ({
  useTaskAttachments: listMock,
  useUploadTaskAttachment: () => ({
    isPending: false,
    mutateAsync: uploadMutateAsyncMock,
  }),
  useDeleteTaskAttachment: () => ({
    isPending: false,
    mutateAsync: deleteMutateAsyncMock,
  }),
}))
vi.mock('@/features/tasks/task-attachment-api', () => ({
  getTaskAttachmentDownloadUrl: downloadUrlMock,
}))
vi.mock('@/lib/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/utils')>()
  return { ...actual, toastError: toastErrorMock, toastSuccess: toastSuccessMock }
})

let container: HTMLDivElement
let root: Root

const attachment: TaskAttachmentDto = {
  id: 'a1',
  taskId: 't1',
  uploaderId: 'u1',
  originalName: '需求文档.pdf',
  contentType: 'application/pdf',
  sizeBytes: 2048,
  createdAt: '2027-01-01T00:00:00.000Z',
  canDelete: true,
}

function mockList(data: TaskAttachmentDto[] = [attachment]) {
  listMock.mockReturnValue({
    data,
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  })
}

async function render(taskId = 't1') {
  await act(async () => {
    root.render(<TaskAttachmentsSection taskId={taskId} />)
  })
}

async function chooseFile(name: string, size = 1024, type = '') {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('file input not found')
  const file = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(file, 'size', { value: size })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

beforeEach(async () => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await changeLanguage('zh-CN')
  listMock.mockReset()
  uploadMutateAsyncMock.mockReset().mockResolvedValue(attachment)
  deleteMutateAsyncMock.mockReset().mockResolvedValue(undefined)
  downloadUrlMock.mockReset()
  toastErrorMock.mockReset()
  toastSuccessMock.mockReset()
  mockList()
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

describe('TaskAttachmentsSection', () => {
  it('展示附件名称、大小、下载按钮并按 canDelete 控制删除按钮', async () => {
    await render()
    expect(container.textContent).toContain('需求文档.pdf')
    expect(container.textContent).toContain('2 KB')
    const download = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('下载'),
    )
    expect(download).toBeDefined()
    const destroy = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('删除'),
    )
    expect(destroy).toBeDefined()

    mockList([{ ...attachment, canDelete: false }])
    await render()
    expect(
      [...container.querySelectorAll('button')].some((b) => b.textContent?.includes('删除')),
    ).toBe(false)
  })

  it('拒绝白名单外文件且不调用上传；合法文件调用上传', async () => {
    await render()
    await chooseFile('index.html', 1024, 'text/html')
    expect(uploadMutateAsyncMock).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith('tasks.attachments.invalidType')

    await chooseFile('notes.txt', 1024)
    expect(uploadMutateAsyncMock).toHaveBeenCalledTimes(1)
    expect(uploadMutateAsyncMock.mock.calls[0]?.[0]).toMatchObject({ name: 'notes.txt' })
  })

  it('达到 10 个附件时上传按钮禁用', async () => {
    mockList(Array.from({ length: 10 }, (_, index) => ({ ...attachment, id: `a${index}` })))
    await render()
    const upload = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('上传附件'),
    )
    expect(upload?.disabled).toBe(true)
  })

  it('点击下载获取短时链接并用隐藏链接下载，不打开新标签页', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    let clickedHref = ''
    let clickedConnected = true
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedHref = this.getAttribute('href') ?? ''
      clickedConnected = this.isConnected
    })
    downloadUrlMock.mockResolvedValue({ url: 'https://download.test/a1', expiresIn: 300 })
    await render()
    const download = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('下载'),
    )
    await act(async () => {
      download?.click()
    })
    await act(async () => {})
    expect(downloadUrlMock).toHaveBeenCalledWith('t1', 'a1')
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(clickedHref).toBe('https://download.test/a1')
    expect(clickedConnected).toBe(true)
    expect(openSpy).not.toHaveBeenCalled()
  })

  it('点击删除先弹出确认框，确认后才调用删除', async () => {
    await render()
    const deleteButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('删除'),
    )
    await act(async () => {
      deleteButton?.click()
    })
    expect(deleteMutateAsyncMock).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('确定要删除“需求文档.pdf”吗？此操作无法撤销。')

    const confirmButton = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('确认删除'),
    )
    expect(confirmButton).toBeDefined()
    await act(async () => {
      confirmButton?.click()
    })
    expect(deleteMutateAsyncMock).toHaveBeenCalledWith('a1')
    expect(toastSuccessMock).toHaveBeenCalledWith('tasks.attachments.deleteSuccess')
  })

  it('删除失败时 toast 错误并保留确认框', async () => {
    deleteMutateAsyncMock.mockRejectedValue(new Error('network'))
    await render()
    const deleteButton = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('删除'),
    )
    await act(async () => {
      deleteButton?.click()
    })
    const confirmButton = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('确认删除'),
    )
    await act(async () => {
      confirmButton?.click()
    })
    expect(toastErrorMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('确定要删除“需求文档.pdf”吗？此操作无法撤销。')
  })

  it('上传失败后恢复可上传状态并 toast 错误', async () => {
    uploadMutateAsyncMock.mockRejectedValue(new Error('network'))
    await render()
    await chooseFile('notes.txt', 1024)
    expect(toastErrorMock).toHaveBeenCalledTimes(1)
    expect(
      [...container.querySelectorAll('button')].find((b) => b.textContent?.includes('上传附件'))
        ?.disabled,
    ).toBe(false)
  })
})

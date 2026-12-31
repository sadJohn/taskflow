import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskDescriptionField } from '@/features/tasks/components/task-description-field'
import { changeLanguage } from '@/i18n'

let container: HTMLDivElement
let root: Root

const uploadTaskImageMock = vi.hoisted(() => vi.fn())
vi.mock('@/features/tasks/task-image-api', () => ({ uploadTaskImage: uploadTaskImageMock }))

function fileOf(type: string, name: string) {
  return new File([new Uint8Array(1)], name, { type })
}

async function chooseFile(type: string, fileName: string) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')
  if (!input) throw new Error('file input not found')
  const file = fileOf(type, fileName)
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

async function pasteFiles(files: File[], text = '') {
  const textarea = container.querySelector('textarea')
  if (!textarea) throw new Error('textarea not found')
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files, getData: (type: string) => (type === 'text/plain' ? text : '') },
  })
  await act(async () => {
    textarea.dispatchEvent(event)
  })
  return event
}

async function renderField(value: string) {
  const onChange = vi.fn()
  await act(async () => {
    root.render(<TaskDescriptionField id="desc" value={value} onChange={onChange} />)
  })
  return onChange
}

function getTab(label: string): HTMLButtonElement {
  const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
    (element) => element.textContent === label,
  )
  if (!tab) throw new Error(`tab not found: ${label}`)
  return tab
}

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

describe('TaskDescriptionField', () => {
  it('默认编辑态，切到预览后渲染 Markdown 并隐藏输入框', async () => {
    await renderField('**加粗**\n第二行')
    expect(getTab('编辑').getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('textarea')).not.toBeNull()

    await act(async () => {
      getTab('预览').click()
    })

    expect(getTab('预览').getAttribute('aria-selected')).toBe('true')
    expect(container.querySelector('#desc-panel-edit')?.hasAttribute('hidden')).toBe(true)
    const previewPanel = container.querySelector('#desc-panel-preview')
    expect(previewPanel?.querySelector('strong')?.textContent).toBe('加粗')
    expect(previewPanel?.innerHTML).toContain('<br')
  })

  it('空内容或纯空白切到预览显示空占位', async () => {
    await renderField('  \n ')
    await act(async () => {
      getTab('预览').click()
    })
    expect(container.querySelector('#desc-panel-preview')?.textContent).toContain(
      '暂无可预览的内容',
    )
  })

  it('切回编辑后输入框重新可见', async () => {
    await renderField('内容')
    await act(async () => {
      getTab('预览').click()
    })
    await act(async () => {
      getTab('编辑').click()
    })
    expect(container.querySelector('#desc-panel-edit')?.hasAttribute('hidden')).toBe(false)
    expect(getTab('编辑').getAttribute('aria-selected')).toBe('true')
  })

  it('选择图片上传后在光标处插入 Markdown 图片', async () => {
    uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/a.png')
    const onChange = await renderField('描述')
    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('textarea not found')
    textarea.setSelectionRange(2, 2)

    await chooseFile('image/png', '截图.png')

    expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith('描述![截图](https://media.test/task-images/u1/a.png)')
  })

  it('已有 10 张图片时禁用插入按钮并提示上限', async () => {
    const value = Array.from(
      { length: 10 },
      (_, i) => `![i${i}](https://media.test/task-images/u1/${i}.png)`,
    ).join('\n')
    await renderField(value)
    const button = [...container.querySelectorAll('button')].find((element) =>
      element.textContent?.includes('插入图片'),
    )
    expect(button?.disabled).toBe(true)
    expect(button?.getAttribute('title')).toBe('描述最多插入 10 张图片')
    expect(container.textContent).toContain('10/10')
  })

  it('上传失败时不修改描述内容', async () => {
    uploadTaskImageMock.mockRejectedValue(new Error('upload failed'))
    const onChange = await renderField('描述')
    await chooseFile('image/png', 'a.png')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('粘贴图片文件在光标处插入 Markdown 图片', async () => {
    uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/paste.png')
    const onChange = await renderField('描述')
    const textarea = container.querySelector('textarea')
    if (!textarea) throw new Error('textarea not found')
    textarea.setSelectionRange(1, 1)

    const event = await pasteFiles([fileOf('image/png', 'image.png')])

    expect(event.defaultPrevented).toBe(true)
    expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith(
      '描![image](https://media.test/task-images/u1/paste.png)述',
    )
  })

  it('一次粘贴多张图片按顺序逐张上传并插入', async () => {
    uploadTaskImageMock
      .mockResolvedValueOnce('https://media.test/task-images/u1/a.png')
      .mockResolvedValueOnce('https://media.test/task-images/u1/b.webp')
    const onChange = await renderField('')
    await pasteFiles([fileOf('image/png', 'a.png'), fileOf('image/webp', 'b.webp')])

    expect(uploadTaskImageMock).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith(
      '![a](https://media.test/task-images/u1/a.png)![b](https://media.test/task-images/u1/b.webp)',
    )
  })

  it('剪贴板含文本时按文本粘贴，不上传图片', async () => {
    const onChange = await renderField('')
    const event = await pasteFiles([fileOf('image/png', 'a.png')], 'hello')

    expect(event.defaultPrevented).toBe(false)
    expect(uploadTaskImageMock).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('粘贴多张图片达到 10 张上限后停止上传并提示', async () => {
    uploadTaskImageMock.mockResolvedValue('https://media.test/task-images/u1/x.png')
    const existing = Array.from(
      { length: 9 },
      (_, i) => `![i${i}](https://media.test/task-images/u1/${i}.png)`,
    ).join('\n')
    const onChange = await renderField(existing)
    await pasteFiles([fileOf('image/png', 'a.png'), fileOf('image/png', 'b.png')])

    expect(uploadTaskImageMock).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('粘贴 GIF 不发起上传', async () => {
    const onChange = await renderField('')
    await pasteFiles([fileOf('image/gif', 'a.gif')])

    expect(uploadTaskImageMock).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('上传中通知父级状态，卸载后忽略过期的上传结果', async () => {
    let resolveUpload: (url: string) => void = () => {}
    uploadTaskImageMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveUpload = resolve
        }),
    )
    const onChange = vi.fn()
    const onUploadingChange = vi.fn()
    const localContainer = document.createElement('div')
    document.body.appendChild(localContainer)
    const localRoot = createRoot(localContainer)
    await act(async () => {
      localRoot.render(
        <TaskDescriptionField
          id="desc"
          value="描述"
          onChange={onChange}
          onUploadingChange={onUploadingChange}
        />,
      )
    })
    const input = localContainer.querySelector<HTMLInputElement>('input[type="file"]')
    if (!input) throw new Error('file input not found')
    Object.defineProperty(input, 'files', {
      value: [fileOf('image/png', 'a.png')],
      configurable: true,
    })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(onUploadingChange).toHaveBeenLastCalledWith(true)
    expect(localContainer.querySelector('textarea')?.disabled).toBe(true)

    await act(async () => {
      localRoot.unmount()
    })
    await act(async () => {
      resolveUpload('https://media.test/task-images/u1/a.png')
    })

    expect(onChange).not.toHaveBeenCalled()
    expect(onUploadingChange).toHaveBeenLastCalledWith(false)
    localContainer.remove()
  })
})

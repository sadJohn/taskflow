import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TaskDescriptionField } from '@/features/tasks/components/task-description-field'
import { changeLanguage } from '@/i18n'

let container: HTMLDivElement
let root: Root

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
})

import { describe, expect, it } from 'vitest'
import {
  getPastedImageFiles,
  insertMarkdownImage,
  taskImageAlt,
  validateTaskImageFile,
} from '@/features/tasks/task-image'

function fileOf(type: string, size: number): File {
  const file = new File([new Uint8Array(1)], 'image.png', { type })
  Object.defineProperty(file, 'size', { value: size })
  return file
}

describe('validateTaskImageFile', () => {
  it('仅接受 png/jpeg/webp，拒绝 gif 与超过 5MB 的文件', () => {
    expect(validateTaskImageFile(fileOf('image/png', 1024))).toBeNull()
    expect(validateTaskImageFile(fileOf('image/jpeg', 5 * 1024 * 1024))).toBeNull()
    expect(validateTaskImageFile(fileOf('image/gif', 1024))).toBe('tasks.image.invalidType')
    expect(validateTaskImageFile(fileOf('image/png', 5 * 1024 * 1024 + 1))).toBe(
      'tasks.image.tooLarge',
    )
  })
})

describe('taskImageAlt', () => {
  it('去掉扩展名并清理 Markdown 特殊字符，空名回退 image', () => {
    expect(taskImageAlt('截图 (1).png')).toBe('截图 1')
    expect(taskImageAlt('.png')).toBe('image')
  })
})

describe('insertMarkdownImage', () => {
  it('在光标处插入并在选区时替换原内容', () => {
    const atCursor = insertMarkdownImage('描述', 2, 2, 'https://media.test/a.png', '截图')
    expect(atCursor.value).toBe('描述![截图](https://media.test/a.png)')
    expect(atCursor.caret).toBe(2 + '![截图](https://media.test/a.png)'.length)

    const replacing = insertMarkdownImage('abXYcd', 2, 4, 'u', 'p')
    expect(replacing).toEqual({ value: 'ab![p](u)cd', caret: 2 + '![p](u)'.length })
  })
})

describe('getPastedImageFiles', () => {
  function clipboardOf(files: File[], text = '') {
    return { files, getData: (type: string) => (type === 'text/plain' ? text : '') }
  }

  it('纯图片粘贴返回图片文件，剪贴板含文本时返回空数组', () => {
    const png = new File([new Uint8Array(1)], 'image.png', { type: 'image/png' })
    const webp = new File([new Uint8Array(1)], 'b.webp', { type: 'image/webp' })
    const txt = new File([new Uint8Array(1)], 'a.txt', { type: 'text/plain' })

    expect(getPastedImageFiles(clipboardOf([png]))).toEqual([png])
    expect(getPastedImageFiles(clipboardOf([png, txt, webp]))).toEqual([png, webp])
    expect(getPastedImageFiles(clipboardOf([png], 'hello'))).toEqual([])
    expect(getPastedImageFiles(clipboardOf([txt]))).toEqual([])
  })
})

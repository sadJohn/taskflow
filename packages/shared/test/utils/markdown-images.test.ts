import { describe, expect, it } from 'vitest'
import { countMarkdownImages, extractTaskImageObjectKeys } from '../../src/utils/markdown-images.js'

describe('countMarkdownImages', () => {
  it('只统计 Markdown 图片语法，忽略普通链接', () => {
    expect(countMarkdownImages('纯文本')).toBe(0)
    expect(countMarkdownImages('[链接](https://a.test)')).toBe(0)
    expect(countMarkdownImages('![a](https://a.test/1.png) 和 ![b](https://a.test/2.png)')).toBe(2)
  })

  it('支持标题、转义 alt 与引用式图片语法', () => {
    expect(countMarkdownImages('![a](https://a.test/1.png "标题")')).toBe(1)
    expect(countMarkdownImages("![a](https://a.test/1.png '标题')")).toBe(1)
    expect(countMarkdownImages('![a](https://a.test/1.png (标题))')).toBe(1)
    expect(countMarkdownImages('![a\\]b](https://a.test/1.png)')).toBe(1)
    expect(countMarkdownImages('![a][ref]\n\n[ref]: https://a.test/1.png')).toBe(1)
    expect(countMarkdownImages('![a][]\n\n[a]: https://a.test/1.png')).toBe(1)
    expect(countMarkdownImages('![a]\n\n[a]: https://a.test/1.png')).toBe(1)
    expect(countMarkdownImages('![a][missing]')).toBe(0)
  })

  it('忽略围栏代码块与行内代码中的图片语法', () => {
    expect(countMarkdownImages('```md\n![a](https://a.test/1.png)\n```')).toBe(0)
    expect(countMarkdownImages('~~~\n![a](https://a.test/1.png)\n~~~')).toBe(0)
    expect(countMarkdownImages('`![a](https://a.test/1.png)`')).toBe(0)
    expect(
      countMarkdownImages('真实 ![a](https://a.test/1.png) 与 `![b](https://a.test/2.png)`'),
    ).toBe(1)
  })
})

describe('extractTaskImageObjectKeys', () => {
  it('从公开 URL 提取去重后的任务图片对象 key，忽略非任务图片与 gif', () => {
    const markdown = [
      '![a](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
      '![b](http://localhost:9000/taskflow-media/task-images/u1/keep.png)',
      '![c](https://cdn.test/avatars/u1/a.webp)',
      '![d](http://localhost:9000/taskflow-media/task-images/u1/anim.gif)',
    ].join('\n')

    expect(extractTaskImageObjectKeys(markdown)).toEqual(['task-images/u1/keep.png'])
  })

  it('支持包含下划线或点的用户目录', () => {
    expect(
      extractTaskImageObjectKeys(
        '![a](http://localhost:9000/taskflow-media/task-images/user_1.id/a.png)',
      ),
    ).toEqual(['task-images/user_1.id/a.png'])
  })
})

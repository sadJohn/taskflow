import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MarkdownContent } from '@/components/markdown-content'

function render(markdown: string): string {
  return renderToStaticMarkup(<MarkdownContent>{markdown}</MarkdownContent>)
}

describe('MarkdownContent', () => {
  it('支持 GFM 表格、任务列表，并保留单个换行', () => {
    const html = render('**加粗**\n第二行\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] 已完成')
    expect(html).toContain('<strong>加粗</strong>')
    expect(html).toContain('<br/>')
    expect(html).toContain('<table>')
    expect(html).toContain('type="checkbox"')
  })

  it('不执行原始 HTML 且过滤 javascript: 链接', () => {
    const html = render('<script>alert(1)</script>\n\n[x](javascript:alert(1))')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('href="javascript:')
  })

  it('链接新窗口安全打开，外部图片懒加载且不带 Referer', () => {
    const html = render('[文档](https://example.com) ![图](https://example.com/a.png)')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('target="_blank"')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain('alt="图"')
    expect(html).toContain('loading="lazy"')
    expect(html.toLowerCase()).toContain('referrerpolicy="no-referrer"')
  })

  it('表格包裹横向滚动容器', () => {
    const html = render('| A |\n| - |\n| 1 |')
    expect(html).toContain('overflow-x-auto')
  })
})

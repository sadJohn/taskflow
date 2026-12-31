import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { cn } from '@/lib/utils'

interface MarkdownContentProps {
  children: string
  className?: string
}

const PROSE_CLASS =
  'prose prose-sm max-w-none break-words dark:prose-invert prose-p:leading-relaxed prose-a:text-primary prose-a:underline-offset-4 prose-pre:overflow-x-auto prose-pre:border prose-pre:bg-muted prose-pre:text-foreground prose-img:max-h-96 prose-img:rounded-md'

export function MarkdownContent({ children, className }: MarkdownContentProps): ReactNode {
  return (
    <div className={cn(PROSE_CLASS, className)}>
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ children: linkChildren, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {linkChildren}
            </a>
          ),
          img: ({ alt, src }) => (
            <img alt={alt ?? ''} src={src} loading="lazy" referrerPolicy="no-referrer" />
          ),
          table: ({ children: tableChildren }) => (
            <div className="overflow-x-auto">
              <table>{tableChildren}</table>
            </div>
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  )
}

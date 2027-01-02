export interface ChartTooltipItem {
  key: string
  label: string
  value: number
  color: string
}

interface ChartTooltipCardProps {
  title?: string
  items: ChartTooltipItem[]
}

/** 图表悬浮提示，沿用主题变量保证深浅色下均清晰可读 */
export function ChartTooltipCard({ title, items }: ChartTooltipCardProps) {
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      {title ? <p className="mb-1 font-medium text-foreground">{title}</p> : null}
      <div className="space-y-1">
        {items.map((item) => (
          <div key={item.key} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.label}
            </span>
            <span className="font-medium tabular-nums">{item.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

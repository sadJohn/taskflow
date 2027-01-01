import * as SelectPrimitive from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { type ComponentProps, useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

// Radix Select 禁止 SelectItem 使用空字符串 value，用该哨兵值表示「未选择 / 全部」选项
export const SELECT_EMPTY_VALUE = '__empty__'

interface ActiveSelect {
  close: () => void
}

let activeSelect: ActiveSelect | null = null

// Radix 会把新展开的 Select 视为更高层的模态层，在当前 pointerdown 事件中移除旧 Select 的外部点击监听，
// 导致旧下拉框不会自动关闭；这里在展开时主动关闭其他 Select，保证任意时刻只有一个下拉框展开
export function Select({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  ...props
}: ComponentProps<typeof SelectPrimitive.Root>) {
  const isControlled = controlledOpen !== undefined
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const open = isControlled ? controlledOpen : uncontrolledOpen
  const openRef = useRef(open)
  openRef.current = open
  const isControlledRef = useRef(isControlled)
  isControlledRef.current = isControlled
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  const setOpen = useCallback((next: boolean) => {
    if (openRef.current === next) return
    openRef.current = next
    if (!isControlledRef.current) setUncontrolledOpen(next)
    onOpenChangeRef.current?.(next)
  }, [])

  const selfRef = useRef<ActiveSelect | null>(null)
  if (selfRef.current === null) {
    selfRef.current = { close: () => setOpen(false) }
  }

  useEffect(() => {
    const self = selfRef.current
    return () => {
      if (activeSelect === self) activeSelect = null
    }
  }, [])

  const handleOpenChange = useCallback(
    (next: boolean) => {
      const self = selfRef.current
      if (next) {
        if (activeSelect && activeSelect !== self) activeSelect.close()
        activeSelect = self
      } else if (activeSelect === self) {
        activeSelect = null
      }
      setOpen(next)
    },
    [setOpen],
  )

  return <SelectPrimitive.Root {...props} open={open} onOpenChange={handleOpenChange} />
}

export const SelectGroup = SelectPrimitive.Group
export const SelectValue = SelectPrimitive.Value

export function SelectTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      className={cn(
        // 下拉展开时 Radix 会把 body 设为 pointer-events: none，这里恢复触发器的可点击性，
        // 保证直接点击另一个 Select 时一次点击即可打开目标
        'pointer-events-auto flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:ring-destructive/40 [&>span]:truncate',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

export function SelectContent({
  className,
  children,
  position = 'popper',
  sideOffset = 4,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        position={position}
        sideOffset={sideOffset}
        className={cn(
          'relative z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-md border bg-popover text-popover-foreground shadow-md data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Viewport data-slot="select-viewport" className="p-1">
          {children}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

export function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      className={cn(
        'relative flex w-full cursor-default select-none items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
        className,
      )}
      {...props}
    >
      <span className="absolute right-2 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check className="size-4" />
        </SelectPrimitive.ItemIndicator>
      </span>
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  )
}

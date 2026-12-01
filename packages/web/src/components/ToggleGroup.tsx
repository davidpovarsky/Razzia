import { Fragment, type ReactNode } from "react"
import clsx from "clsx"
import type { LucideIcon } from "lucide-react"
import { ToggleGroup as RadixToggleGroup } from "radix-ui"
import { twMerge } from "tailwind-merge"

interface Item<T extends string> {
  value: T
  label: string
  icon?: LucideIcon
}

interface Props<T extends string> {
  items: Array<Item<T>>
  value: T
  onChange: (_value: T) => void
  iconOnly?: boolean
  className?: string
  "aria-label"?: string
  dir?: "ltr" | "rtl"
  itemMetadata?: (
    value: T,
    index: number,
  ) => { "data-testid"?: string; "data-group"?: string }
  beforeItem?: (value: T, index: number) => ReactNode
}

const ToggleGroup = <T extends string>({
  items,
  value,
  onChange,
  iconOnly,
  className,
  "aria-label": ariaLabel,
  dir,
  itemMetadata,
  beforeItem,
}: Props<T>) => (
  <RadixToggleGroup.Root
    type="single"
    data-studio-segments="true"
    aria-label={ariaLabel}
    dir={dir}
    value={value}
    onValueChange={(next) => {
      if (next) {
        onChange(next as T)
      }
    }}
    className={twMerge(
      clsx(
        "bg-accent flex min-h-10 max-w-full min-w-0 flex-wrap items-stretch gap-0.5 rounded-full p-0.5",
        className,
      ),
    )}
  >
    {items.map(({ value: itemValue, label, icon: Icon }, index) => (
      <Fragment key={itemValue}>
        {beforeItem?.(itemValue, index)}
        <RadixToggleGroup.Item
          {...itemMetadata?.(itemValue, index)}
          key={itemValue}
          value={itemValue}
          aria-label={iconOnly ? label : undefined}
          className={clsx(
            "text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground focus-visible:outline-primary flex min-h-9 max-w-full min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm font-semibold break-words whitespace-normal focus-visible:outline-2",
            iconOnly ? "px-2.5" : "px-3",
          )}
        >
          {Icon && <Icon className="size-4 shrink-0" />}
          {!iconOnly && label}
        </RadixToggleGroup.Item>
      </Fragment>
    ))}
  </RadixToggleGroup.Root>
)

export default ToggleGroup

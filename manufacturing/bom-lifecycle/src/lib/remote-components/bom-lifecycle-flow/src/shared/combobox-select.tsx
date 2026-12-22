import * as React from 'react'
import { UnfoldMoreIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  buttonVariants,
  cn
} from '@xpert-ai/plugin-shadcn-ui'

export interface ComboboxSelectOption {
  value: string
  label: string
  description?: string
  keywords?: string[]
}

export function ComboboxSelect({
  id,
  value,
  options,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  clearLabel,
  disabled = false,
  invalid = false,
  modal = false,
  triggerClassName,
  getCustomOption,
  onSearchChange,
  onChange
}: {
  id: string
  value: string
  options: ComboboxSelectOption[]
  placeholder: string
  searchPlaceholder: string
  emptyLabel: string
  clearLabel?: string
  disabled?: boolean
  invalid?: boolean
  /** Enable inside modal Dialogs so the scroll lock does not swallow wheel events over the list. */
  modal?: boolean
  triggerClassName?: string
  getCustomOption?: (query: string) => ComboboxSelectOption | undefined
  onSearchChange?: (value: string) => void
  onChange: (value: string) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const selected = options.find((option) => option.value === value)
  const customOption = getCustomOption?.(query)
  const displayValue = selected?.label ?? value.trim()
  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) { setQuery(''); onSearchChange?.('') }
  }

  return <Popover open={open} onOpenChange={changeOpen} modal={modal}>
    <PopoverTrigger
      id={id}
      type="button"
      role="combobox"
      aria-expanded={open}
      aria-invalid={invalid}
      aria-label={placeholder}
      disabled={disabled}
      data-testid={id}
      className={cn(
        buttonVariants({ variant: 'outline' }),
        'justify-between bg-background px-3 font-normal',
        !displayValue && 'text-muted-foreground',
        invalid && 'border-destructive',
        triggerClassName
      )}
    >
      <span className="truncate">{displayValue || placeholder}</span>
      <Icon icon={UnfoldMoreIcon} className="size-4 shrink-0 opacity-50" />
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[var(--radix-popper-anchor-width)] min-w-0 p-0" data-testid={`${id}-content`}>
      <Command>
        <CommandInput
          value={query}
          onValueChange={(next) => { setQuery(next.slice(0, 80)); onSearchChange?.(next.slice(0, 80)) }}
          placeholder={searchPlaceholder}
          data-testid={`${id}-search`}
        />
        <CommandList>
          <CommandEmpty>{emptyLabel}</CommandEmpty>
          <CommandGroup>
            {clearLabel && <CommandItem
              value={`__unset__ ${clearLabel}`}
              data-checked={!value ? 'true' : 'false'}
              onSelect={() => { onChange(''); changeOpen(false) }}
            >{clearLabel}</CommandItem>}
            {customOption && <CommandItem
              value={`${customOption.value} ${customOption.label} ${(customOption.keywords ?? []).join(' ')}`}
              onSelect={() => { onChange(customOption.value); changeOpen(false) }}
            >{customOption.label}</CommandItem>}
            {options.map((option) => <CommandItem
              key={option.value}
              value={`${option.value} ${option.label} ${option.description ?? ''} ${(option.keywords ?? []).join(' ')}`}
              data-checked={option.value === value ? 'true' : 'false'}
              onSelect={() => { onChange(option.value); changeOpen(false) }}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{option.label}</span>
                {option.description && <span className="block truncate text-xs text-muted-foreground">{option.description}</span>}
              </span>
            </CommandItem>)}
          </CommandGroup>
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
}

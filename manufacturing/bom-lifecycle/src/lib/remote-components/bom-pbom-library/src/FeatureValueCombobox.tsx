import * as React from 'react'
import { ArrowDown01Icon, Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Icon, Input, Popover, PopoverAnchor, PopoverContent, PopoverTrigger, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import type { createPbomLibraryI18n } from './i18n'

export function FeatureOptionSelect({ id, options, value, disabled, placeholder, onChange }: {
  id: string; options: { value: string; label: string }[]; value: string; disabled: boolean; placeholder: string; onChange: (value: string) => void
}) {
  return <Select value={value || undefined} disabled={disabled} onValueChange={onChange}>
    <SelectTrigger id={id} className="w-full"><SelectValue placeholder={placeholder}/></SelectTrigger>
    <SelectContent>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
  </Select>
}

export function FeatureValueCombobox({ id, options, text, selected, multiple, disabled, i18n, onTextChange, onSelectedChange }: {
  id: string; options: { value: string; label: string }[]; text: string; selected: string[]; multiple: boolean; disabled: boolean
  i18n: ReturnType<typeof createPbomLibraryI18n>; onTextChange: (value: string) => void; onSelectedChange: (values: string[]) => void
}) {
  const [open, setOpen] = React.useState(false)
  const [filter, setFilter] = React.useState('')
  const [active, setActive] = React.useState(-1)
  const anchor = React.useRef<HTMLDivElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const listId = `${id}-options`
  const available = options.filter(option => !multiple || !selected.includes(option.value))
  const visible = available.filter(option => `${option.value} ${option.label}`.toLowerCase().includes(filter.trim().toLowerCase()))
  const expand = (value: boolean) => { setOpen(value); setFilter(''); setActive(-1) }
  const choose = (value: string) => {
    if (multiple) { onSelectedChange([...new Set([...selected, ...value.split(/[\n,，;；]+/).map(item => item.trim()).filter(Boolean)])]); onTextChange('') }
    else onTextChange(value)
    anchor.current?.querySelector('input')?.focus({ preventScroll: true })
    expand(false)
  }
  React.useEffect(() => { if (open && active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' }) }, [open, active])
  const keyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); setFilter(''); setActive(available.length ? event.key === 'ArrowDown' ? 0 : available.length - 1 : -1) }
      else setActive(index => !visible.length ? -1 : index < 0 ? event.key === 'ArrowDown' ? 0 : visible.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length)
    } else if (event.key === 'Enter' && (open || multiple)) {
      event.preventDefault()
      if (open && visible[active]) choose(visible[active].value)
      else if (multiple && text.trim()) choose(text)
      else expand(false)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); expand(false)
    } else if (event.key === 'Tab') expand(false)
    else if (event.key === 'Backspace' && multiple && !text && selected.length) onSelectedChange(selected.slice(0, -1))
  }
  return <div className="grid min-w-0 gap-2">
    <Popover open={open && !disabled} onOpenChange={expand}>
      <PopoverAnchor asChild>
        <div ref={anchor} className="relative min-w-0">
          <Input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && !disabled} aria-controls={open ? listId : undefined}
            aria-activedescendant={open && visible[active] ? `${listId}-${active}` : undefined}
            autoComplete="off" className="pr-10" disabled={disabled} value={text}
            placeholder={i18n.t(multiple ? 'feature.multiComboHint' : 'feature.comboHint')}
            onFocus={() => expand(true)} onKeyDown={keyDown}
            onChange={event => { onTextChange(event.target.value); setFilter(event.target.value); setOpen(true); setActive(-1) }}/>
          <PopoverTrigger asChild><button type="button" tabIndex={-1} disabled={disabled} aria-label={i18n.t('feature.options')}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-50"
            onMouseDown={event => event.preventDefault()}><Icon icon={ArrowDown01Icon} className="size-4"/></button></PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-1" onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
        onEscapeKeyDown={event => { event.preventDefault(); event.stopPropagation(); expand(false) }}
        onInteractOutside={event => { if (event.target instanceof Node && anchor.current?.contains(event.target)) event.preventDefault() }}>
        <div ref={list} id={listId} role="listbox" aria-label={i18n.t('feature.options')} className="max-h-52 overflow-y-auto">
          {visible.map((option, index) => <button key={option.value} id={`${listId}-${index}`} type="button" role="option" tabIndex={-1}
            aria-selected={multiple ? selected.includes(option.value) : option.value === text}
            className={`flex w-full items-center gap-2 rounded-sm px-2 py-2 text-left text-sm ${active === index ? 'bg-accent text-accent-foreground' : 'hover:bg-accent'}`}
            onMouseMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(option.value)}>
            <span className="min-w-0 flex-1 break-words">{option.label}{option.label !== option.value && <span className="ml-2 text-muted-foreground">{option.value}</span>}</span>
            {option.value === text && <Icon icon={Tick02Icon} className="size-4 shrink-0"/>}
          </button>)}
          {!visible.length && <p className="px-2 py-3 text-sm text-muted-foreground">{i18n.t('feature.customHint')}</p>}
        </div>
      </PopoverContent>
    </Popover>
    {multiple && selected.length > 0 && <div className="flex min-w-0 flex-wrap gap-1.5">
      {selected.map(value => <span key={value} className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted px-2 py-1 text-sm">
        <span className="min-w-0 break-words">{options.find(option => option.value === value)?.label ?? value}</span>
        <button type="button" disabled={disabled} aria-label={i18n.t('feature.removeValue', { value })} className="shrink-0 rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSelectedChange(selected.filter(item => item !== value))}><Icon icon={Cancel01Icon} className="size-3.5"/></button>
      </span>)}
    </div>}
  </div>
}

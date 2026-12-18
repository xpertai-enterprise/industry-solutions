import { useState, type ReactNode } from 'react'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn
} from '@xpert-ai/shadcn-ui'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Entry, Voucher } from '../domain/types'
import { flowNames, money } from '../domain/ledger'
import { voucherText, type Copy } from './vouchers.locale'

export function Choice({
  label,
  value,
  options,
  change,
  className
}: {
  label: string
  value: string
  options: [string, string][]
  change: (v: string) => void
  className?: string
}) {
  return (
    <Select value={value} onValueChange={change}>
      <SelectTrigger className={cn('min-w-0 text-[13px]', className)} aria-label={label}>
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([id, name]) => (
          <SelectItem key={id} value={id}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function AccountPicker({
  value,
  options,
  change,
  label,
  prompt,
  empty
}: {
  value: string
  options: { code: string; name: string }[]
  change: (code: string) => void
  label: string
  prompt: string
  empty: string
}) {
  const [open, setOpen] = useState(false)
  const selected = options.find((item) => item.code === value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={label}
          className="w-full min-w-0 justify-between gap-1 px-2 text-[13px] font-normal"
        >
          {selected ? (
            <span className="min-w-0 truncate">
              <span className="mr-1.5 text-xs text-muted-foreground tabular-nums">{selected.code}</span>
              {selected.name}
            </span>
          ) : (
            <span className="truncate text-muted-foreground">{prompt}</span>
          )}
          <Icon icon={ArrowDown01Icon} aria-hidden className="size-3.5 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[90vw] p-0">
        <Command label={label}>
          <CommandInput placeholder={prompt} />
          <CommandList>
            <CommandEmpty>{empty}</CommandEmpty>
            {options.map((item) => (
              <CommandItem
                key={item.code}
                value={item.code + ' ' + item.name}
                onSelect={() => {
                  change(item.code)
                  setOpen(false)
                }}
              >
                <span className="text-xs text-muted-foreground tabular-nums">{item.code}</span>
                {item.name}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function ActionDialog({
  title,
  detail,
  cancel,
  action,
  submit,
  close,
  children,
  disabled,
  wide
}: {
  title: string
  detail: string
  cancel: string
  action?: string
  submit?: () => void
  close: () => void
  children?: ReactNode
  disabled?: boolean
  wide?: boolean
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn('max-h-[90dvh] overflow-y-auto', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-words">{detail}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {cancel}
          </Button>
          {action && submit && (
            <Button onClick={submit} disabled={disabled}>
              {action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ConfirmAction({
  title,
  detail,
  cancel,
  action,
  submit,
  close,
  children,
  disabled
}: {
  title: string
  detail: string
  cancel: string
  action: string
  submit: () => void
  close: () => void
  children?: ReactNode
  disabled?: boolean
}) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <AlertDialogContent className="max-h-[90dvh] max-w-[calc(100vw-2rem)] overflow-y-auto data-[size=default]:sm:max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{detail}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>{cancel}</AlertDialogCancel>
          <AlertDialogAction disabled={disabled} onClick={submit}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export const total = (entries: Entry[], key: 'debit' | 'credit' = 'debit') =>
  entries.reduce((sum, row) => sum + row[key], 0)
export const fingerprint = (entries: Entry[]) =>
  JSON.stringify(entries.map((e) => [e.code, e.aux, e.memo, e.flow, e.debit, e.credit]))
export const editable = (v: Voucher) => v.status === 'draft' || v.status === 'returned'
export function Mark({ v, t }: { v: Voucher; t: Copy }) {
  const variant = {
    draft: 'secondary',
    returned: 'destructive',
    pending: 'warning',
    approved: 'info',
    posted: 'success'
  } as const
  return <Badge variant={variant[v.status]}>{t[v.status]}</Badge>
}

export function Preview({ context, entries }: { context: FinanceProps; entries: Entry[] }) {
  const { book, locale } = context
  const t = voucherText[locale]
  return (
    <div className="grid gap-1 text-xs leading-5 tabular-nums">
      {entries.map((e, i) => (
        <div key={i} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
          <span className="min-w-0 break-words">
            {[
              e.code,
              book.accounts.find((a) => a.code === e.code)?.name,
              e.aux,
              e.flow && flowNames[e.flow][locale === 'zh-CN' ? 0 : 1],
              e.memo
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="ml-auto font-medium">
            {[e.debit && t.debit + ' ' + money(e.debit), e.credit && t.credit + ' ' + money(e.credit)]
              .filter(Boolean)
              .join(' / ') || '—'}
          </span>
        </div>
      ))}
    </div>
  )
}

import { useRef, useState, type KeyboardEvent } from 'react'
import {
  Icon,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Textarea
} from '@xpert-ai/shadcn-ui'
import { Add01Icon, ClipboardPasteIcon, CopyIcon, Delete02Icon, EqualIcon } from '@hugeicons/core-free-icons'
import { closingOnlyMessage, decimal, flowNames, manualAccount, money, parseAmount } from '../domain/ledger'
import type { FinanceProps } from './view-types'
import type { Entry, Flow } from '../domain/types'
import { voucherText } from './vouchers.locale'
import { AccountPicker, ActionDialog, Choice, Preview, total } from './vouchers.ui'
import { MAX_VOUCHER_LINES, balancingAmounts, uppercaseCny } from './vouchers.model'

export type EditRow = Omit<Entry, 'debit' | 'credit'> & { key: number; debit: string; credit: string }
const format = (n: number) => (n ? decimal(n) : '')
export function editRow(e: Entry, key: number): EditRow {
  return { ...e, key, debit: format(e.debit), credit: format(e.credit) }
}
export function parseRow({ code, debit, credit, memo, aux, flow }: EditRow): Entry {
  return {
    code,
    debit: parseAmount(debit) ?? NaN,
    credit: parseAmount(credit) ?? NaN,
    flow,
    aux: aux?.trim() || undefined,
    memo: memo?.trim() || undefined
  }
}
const flowKeys = Object.keys(flowNames) as Flow[]

function Paste({
  context,
  add,
  close,
  capacity
}: {
  context: FinanceProps
  add: (entries: Entry[]) => void
  close: () => void
  capacity: number
}) {
  const [text, setText] = useState('')
  const t = voucherText[context.locale]
  const result: Entry[] = []
  let error = ''
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const columns = line.split('\t').map((x) => x.trim())
    const [code, left, right, aux, memo] = columns
    const account = context.book.accounts.find((a) => a.code === code)
    if (account && !manualAccount(account)) {
      error = closingOnlyMessage(context.locale)
      break
    }
    const debit = parseAmount(left ?? ''),
      credit = parseAmount(right ?? '')
    if (
      !account ||
      debit == null ||
      credit == null ||
      debit > 0 === credit > 0 ||
      result.length >= 100 ||
      columns.length < 3 ||
      columns.length > 5
    ) {
      error = t.pasteError
      break
    }
    result.push({ code, debit, credit, aux, memo })
  }
  if (result.length > capacity) error = t.rowLimit
  return (
    <ActionDialog
      title={t.paste}
      detail={t.pasteNote}
      cancel={t.cancel}
      close={close}
      action={t.pasteRows + ' (' + result.length + ')'}
      disabled={!!error || !result.length}
      submit={() => {
        add(result)
        close()
      }}
    >
      <Textarea
        className="min-h-28 font-mono"
        value={text}
        aria-label={t.pasteValue}
        onChange={(e) => setText(e.target.value)}
      />
      {error ? (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      ) : (
        <div className="max-h-64 overflow-auto">
          <Preview context={context} entries={result} />
        </div>
      )}
    </ActionDialog>
  )
}

export function Entries({
  context,
  rows,
  setRows,
  canEdit,
  editMemos,
  summary,
  visit
}: {
  context: FinanceProps
  rows: EditRow[]
  setRows: (r: EditRow[]) => void
  canEdit: boolean
  editMemos: boolean
  summary: string
  visit: (code: string) => void
}) {
  const { book, locale } = context
  const t = voucherText[locale]
  const [paste, setPaste] = useState(false)
  const table = useRef<HTMLDivElement>(null)
  const nextKey = rows.reduce((n, r) => Math.max(n, r.key + 1), 0)
  const full = rows.length >= MAX_VOUCHER_LINES
  const blank = rows.every((r) => !r.code && !r.debit && !r.credit && !r.memo && !r.aux)
  const selectable = book.accounts.filter(manualAccount)
  const entries = rows.map(parseRow)
  const amountsByLine = balancingAmounts(entries)
  const debit = total(entries),
    credit = total(entries, 'credit')
  const display = (n: number) => (Number.isFinite(n) ? money(n) : '—')
  const change = (row: EditRow, fields: Partial<EditRow>) =>
    setRows(rows.map((r) => (row === r ? { ...r, ...fields } : r)))
  const focusCell = (key: number, selector: string) => {
    requestAnimationFrame(() => {
      const target = table.current?.querySelector('[data-entry="' + key + '"]')?.querySelector<HTMLElement>(selector)
      target?.focus()
      if (target instanceof HTMLInputElement) target.select()
    })
  }
  const insert = (index: number, copy?: EditRow) => {
    if (full) return
    const next = copy ? { ...copy, key: nextKey } : { key: nextKey, code: '', debit: '', credit: '' }
    setRows([...rows.slice(0, index + 1), next, ...rows.slice(index + 1)])
    focusCell(nextKey, 'input')
  }
  const advance = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    const fields = Array.from(
      event.currentTarget.closest('tr')?.querySelectorAll<HTMLElement>('input,button[role="combobox"]') ?? []
    )
    const next = fields[fields.indexOf(event.currentTarget) + 1]
    if (next) {
      next.focus()
      if (next instanceof HTMLInputElement) next.select()
    } else if (rows[index + 1]) focusCell(rows[index + 1].key, 'input')
    else if (canEdit) insert(index)
  }
  const patchCode = (row: EditRow, code: string) => {
    const old = book.accounts.find((a) => a.code === row.code)
    const next = book.accounts.find((a) => a.code === code)
    change(row, { code, aux: old?.aux === next?.aux ? row.aux : undefined, flow: next?.cash ? row.flow : undefined })
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-medium">
          {t.notes} <span className="ml-1 text-xs text-muted-foreground">{rows.length}</span>
        </h3>
        {canEdit && <span className="mr-auto ml-1 text-xs text-muted-foreground">{full ? t.rowLimit : t.keyHint}</span>}
        {canEdit && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setPaste(true)}>
              <Icon icon={ClipboardPasteIcon} />
              {t.paste}
            </Button>
            <Button variant="outline" size="sm" disabled={full} onClick={() => insert(rows.length - 1)}>
              <Icon icon={Add01Icon} />
              {t.add}
            </Button>
          </div>
        )}
      </div>
      <div ref={table} className="@container min-w-0 overflow-hidden rounded-lg border">
        <Table
          aria-label={t.notes}
          className="w-full table-fixed text-[13px] tabular-nums @max-[670px]:block @min-[670px]:[&_td]:px-1.5 @min-[670px]:[&_td]:py-2 @min-[670px]:[&_th]:px-1.5"
        >
          <TableHeader className="bg-muted/50 @max-[670px]:sr-only">
            <TableRow>
              <TableHead className="w-10 text-center text-xs">{t.sequence}</TableHead>
              <TableHead className="w-[17%]">{t.entryNote}</TableHead>
              <TableHead>{t.account}</TableHead>
              <TableHead className="w-[17%]">{t.aux}</TableHead>
              <TableHead className="w-[15%] text-right">{t.debit}</TableHead>
              <TableHead className="w-[15%] text-right">{t.credit}</TableHead>
              {canEdit && (
                <TableHead className="w-[114px] @max-[900px]:w-[74px]">
                  <span className="sr-only">{t.line}</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody className="@max-[670px]:block">
            {rows.map((row, index) => {
              const account = book.accounts.find((a) => a.code === row.code)
              const e = entries[index]
              const label = t.line + ' ' + (index + 1) + ' · '
              const amounts = amountsByLine[index]
              const balance = () => {
                if (!amounts) return
                change(row, amounts)
                focusCell(row.key, amounts.debit ? '[data-side="debit"]' : '[data-side="credit"]')
              }
              const dim = account?.aux ? t[account.aux] : t.aux
              return (
                <TableRow
                  key={row.key}
                  data-entry={row.key}
                  className="relative focus-within:bg-primary/5 @max-[670px]:grid @max-[670px]:grid-cols-2"
                >
                  <TableCell className="text-center text-xs text-muted-foreground @max-[670px]:col-span-2 @max-[670px]:text-left">
                    <span className="@min-[670px]:hidden">{t.line} </span>
                    {index + 1}
                  </TableCell>
                  <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] @max-[670px]:col-span-2">
                    {editMemos ? (
                      <Input
                        aria-label={label + t.entryNote}
                        className="min-w-0 px-2 text-[13px]"
                        placeholder={summary || t.useSummary}
                        maxLength={150}
                        value={row.memo ?? ''}
                        onKeyDown={(event) => advance(event, index)}
                        onChange={(ev) => change(row, { memo: ev.target.value })}
                      />
                    ) : (
                      row.memo || summary || '—'
                    )}
                  </TableCell>
                  <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] @max-[670px]:col-span-2">
                    {canEdit ? (
                      <div className="grid min-w-0 gap-1.5">
                        <AccountPicker
                          value={row.code}
                          options={selectable}
                          change={(code) => patchCode(row, code)}
                          afterPick={(code) => {
                            const target = selectable.find((a) => a.code === code)
                            focusCell(
                              row.key,
                              target?.cash || target?.aux
                                ? '[data-aux] input, [data-aux] button'
                                : '[data-side="debit"]'
                            )
                          }}
                          label={label + t.account}
                          prompt={t.codeName}
                          empty={t.empty}
                        />
                      </div>
                    ) : (
                      <>
                        <Button
                          className="h-auto max-w-full p-0 text-left whitespace-normal"
                          variant="link"
                          size="sm"
                          onClick={() => visit(row.code)}
                        >
                          {row.code} · {account?.name}
                        </Button>
                      </>
                    )}
                  </TableCell>
                  <TableCell
                    data-aux=""
                    className="min-w-0 whitespace-normal [overflow-wrap:anywhere] @max-[670px]:col-span-2"
                  >
                    {account?.cash && (
                      <>
                        <div className="mb-1 text-xs text-muted-foreground @min-[670px]:sr-only">{t.flow}</div>
                        {canEdit ? (
                          <Choice
                            value={row.flow ?? ''}
                            label={label + t.flow}
                            className="w-full"
                            options={flowKeys.map((f) => [f, flowNames[f][locale === 'zh-CN' ? 0 : 1]])}
                            change={(f) => change(row, { flow: flowKeys.find((k) => k === f) })}
                            afterPick={() =>
                              focusCell(row.key, account.aux ? '[data-aux] input' : '[data-side="debit"]')
                            }
                          />
                        ) : row.flow ? (
                          flowNames[row.flow][locale === 'zh-CN' ? 0 : 1]
                        ) : (
                          '—'
                        )}
                      </>
                    )}
                    {(!account?.cash || account.aux || row.aux) &&
                      (canEdit || row.aux ? (
                        <>
                          <div className="mb-1 text-xs text-muted-foreground @min-[670px]:sr-only">
                            {dim}
                            {account?.aux && canEdit && <span className="text-destructive"> *</span>}
                          </div>
                          {canEdit ? (
                            <Input
                              aria-label={label + dim}
                              value={row.aux ?? ''}
                              placeholder={account?.aux ? dim + ' *' : dim}
                              maxLength={80}
                              onKeyDown={(event) => advance(event, index)}
                              onChange={(ev) => change(row, { aux: ev.target.value })}
                            />
                          ) : (
                            row.aux
                          )}
                        </>
                      ) : (
                        '—'
                      ))}
                  </TableCell>
                  {(['debit', 'credit'] as const).map((side) => (
                    <TableCell
                      key={side}
                      className="min-w-0 pr-3 text-right whitespace-normal [overflow-wrap:anywhere]"
                    >
                      <span className="mb-1 block text-xs text-muted-foreground @min-[670px]:hidden">{t[side]}</span>
                      {canEdit ? (
                        <Input
                          aria-label={label + t[side]}
                          data-side={side}
                          inputMode="decimal"
                          className="px-2 text-right tabular-nums [font-variant-numeric:tabular-nums]"
                          value={row[side]}
                          placeholder="—"
                          title={t.keyHint}
                          aria-invalid={isNaN(e[side]) || (e.debit > 0 && e.credit > 0)}
                          onDoubleClick={balance}
                          onKeyDown={(event) => {
                            if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
                            if (event.key === '=') {
                              event.preventDefault()
                              balance()
                            } else if (event.key === ' ') {
                              event.preventDefault()
                              if (event.repeat) return
                              change(row, { debit: row.credit, credit: row.debit })
                              focusCell(row.key, side === 'debit' ? '[data-side="credit"]' : '[data-side="debit"]')
                            } else advance(event, index)
                          }}
                          onChange={(ev) => change(row, { [side]: ev.target.value })}
                        />
                      ) : e[side] ? (
                        money(e[side])
                      ) : (
                        '—'
                      )}
                    </TableCell>
                  ))}
                  {canEdit && (
                    <TableCell className="@max-[670px]:absolute @max-[670px]:top-0 @max-[670px]:right-1 @max-[670px]:py-0.5">
                      <div className="flex items-center justify-end gap-0.5 text-muted-foreground @min-[670px]:@max-[900px]:grid @min-[670px]:@max-[900px]:grid-cols-2">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.balanceRow}
                          title={t.balanceRow}
                          disabled={!amounts}
                          onClick={balance}
                        >
                          <Icon icon={EqualIcon} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.insert}
                          title={t.insert}
                          disabled={full}
                          onClick={() => insert(index)}
                        >
                          <Icon icon={Add01Icon} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.copy}
                          title={t.copy}
                          disabled={full}
                          onClick={() => insert(index, row)}
                        >
                          <Icon icon={CopyIcon} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.delete}
                          title={t.delete}
                          disabled={rows.length <= 2}
                          onClick={() => setRows(rows.filter((other) => other.key !== row.key))}
                        >
                          <Icon icon={Delete02Icon} />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter className="@max-[670px]:block">
            <TableRow className="font-semibold @max-[670px]:grid @max-[670px]:grid-cols-2">
              <TableCell colSpan={4} className="py-3 pl-3 whitespace-normal @max-[670px]:col-span-2 @max-[670px]:pb-0">
                {t.total}
                <span className="ml-3 text-xs font-normal text-muted-foreground">{t.upper}</span>
                <span className="ml-1 font-medium text-primary">{debit === credit ? uppercaseCny(debit) : '—'}</span>
              </TableCell>
              {(['debit', 'credit'] as const).map((side) => (
                <TableCell key={side} className="pr-3 text-right whitespace-normal [overflow-wrap:anywhere]">
                  <span className="mb-1 block text-xs text-muted-foreground @min-[670px]:hidden">{t[side]}</span>
                  {display(side === 'debit' ? debit : credit)}
                </TableCell>
              ))}
              {canEdit && <TableCell className="@max-[670px]:hidden" />}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
      {paste && (
        <Paste
          context={context}
          capacity={MAX_VOUCHER_LINES - (blank ? 0 : rows.length)}
          close={() => setPaste(false)}
          add={(entries) => {
            const next = [...(blank ? [] : rows), ...entries.map((e, i) => editRow(e, nextKey + i))]
            if (next.length < 2) next.push({ key: nextKey + 1, code: '', debit: '', credit: '' })
            setRows(next)
          }}
        />
      )}
    </>
  )
}

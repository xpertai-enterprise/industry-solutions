import { useState } from 'react'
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
  Textarea,
  cn
} from '@xpert-ai/shadcn-ui'
import { Add01Icon, ClipboardPasteIcon, CopyIcon, Delete02Icon, EqualIcon } from '@hugeicons/core-free-icons'
import { closingOnlyMessage, decimal, flowNames, manualAccount, money, parseAmount } from '../domain/ledger'
import type { FinanceProps } from './view-types'
import type { Entry, Flow } from '../domain/types'
import { voucherText } from './vouchers.locale'
import { AccountPicker, ActionDialog, Choice, Preview, total } from './vouchers.ui'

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

function Paste({ context, add, close }: { context: FinanceProps; add: (entries: Entry[]) => void; close: () => void }) {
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
  visit
}: {
  context: FinanceProps
  rows: EditRow[]
  setRows: (r: EditRow[]) => void
  canEdit: boolean
  visit: (code: string) => void
}) {
  const { book, locale } = context
  const t = voucherText[locale]
  const [paste, setPaste] = useState(false)
  const nextKey = rows.reduce((n, r) => Math.max(n, r.key + 1), 0)
  const selectable = book.accounts.filter(manualAccount)
  const entries = rows.map(parseRow)
  const debit = total(entries),
    credit = total(entries, 'credit')
  const display = (n: number) => (Number.isFinite(n) ? money(n) : '—')
  const change = (row: EditRow, fields: Partial<EditRow>) =>
    setRows(rows.map((r) => (row === r ? { ...r, ...fields } : r)))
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
        {canEdit && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="ghost" size="sm" onClick={() => setPaste(true)}>
              <Icon icon={ClipboardPasteIcon} />
              {t.paste}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRows([...rows, { key: nextKey, code: '', debit: '', credit: '' }])}
            >
              <Icon icon={Add01Icon} />
              {t.add}
            </Button>
          </div>
        )}
      </div>
      <div className="@container min-w-0 overflow-hidden rounded-lg border">
        <Table aria-label={t.notes} className="w-full table-fixed text-[13px] tabular-nums @max-[670px]:block">
          <TableHeader className="bg-muted/50 @max-[670px]:sr-only">
            <TableRow>
              <TableHead className="w-9 text-center">#</TableHead>
              <TableHead>
                {t.account} / {t.entryNote}
              </TableHead>
              <TableHead className="w-[21%]">{t.aux}</TableHead>
              <TableHead className="w-[18%] pr-3 text-right">{t.debit}</TableHead>
              <TableHead className="w-[18%] pr-3 text-right">{t.credit}</TableHead>
              {canEdit && (
                <TableHead className="w-[102px]">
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
              const difference = debit - e.debit - credit + e.credit
              const dim = account?.aux ? t[account.aux] : t.aux
              return (
                <TableRow key={row.key} className="relative @max-[670px]:grid @max-[670px]:grid-cols-2">
                  <TableCell className="text-center text-xs text-muted-foreground @max-[670px]:col-span-2 @max-[670px]:text-left">
                    <span className="@min-[670px]:hidden">{t.line} </span>
                    {index + 1}
                  </TableCell>
                  <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] @max-[670px]:col-span-2">
                    {canEdit ? (
                      <div className="grid min-w-0 gap-1.5">
                        <AccountPicker
                          value={row.code}
                          options={selectable}
                          change={(code) => patchCode(row, code)}
                          label={label + t.account}
                          prompt={t.codeName}
                          empty={t.empty}
                        />
                        <Input
                          aria-label={label + t.entryNote}
                          className="h-7 px-2 text-xs md:text-xs"
                          placeholder={t.useSummary}
                          maxLength={150}
                          value={row.memo ?? ''}
                          onChange={(ev) => change(row, { memo: ev.target.value })}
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
                        {row.memo && <p className="mt-1 text-xs text-muted-foreground">{row.memo}</p>}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="min-w-0 whitespace-normal [overflow-wrap:anywhere] @max-[670px]:col-span-2">
                    {account?.cash && (
                      <>
                        <div className="mb-1 text-xs text-muted-foreground">{t.flow}</div>
                        {canEdit ? (
                          <Choice
                            value={row.flow ?? ''}
                            label={label + t.flow}
                            className="w-full"
                            options={flowKeys.map((f) => [f, flowNames[f][locale === 'zh-CN' ? 0 : 1]])}
                            change={(f) => change(row, { flow: flowKeys.find((k) => k === f) })}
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
                          <div className="mb-1 text-xs text-muted-foreground">
                            {dim}
                            {account?.aux && canEdit && <span className="text-destructive"> *</span>}
                          </div>
                          {canEdit ? (
                            <Input
                              aria-label={label + dim}
                              value={row.aux ?? ''}
                              placeholder={account?.aux ? t.required : dim}
                              maxLength={80}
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
                          inputMode="decimal"
                          className="px-2 text-right tabular-nums"
                          value={row[side]}
                          placeholder="—"
                          aria-invalid={isNaN(e[side]) || (e.debit > 0 && e.credit > 0)}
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
                      <div className="flex items-center justify-end gap-1 text-muted-foreground">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.balanceRow}
                          title={t.balanceRow}
                          disabled={!Number.isFinite(difference) || !difference}
                          onClick={() =>
                            change(row, {
                              debit: format(Math.max(0, -difference)),
                              credit: format(Math.max(0, difference))
                            })
                          }
                        >
                          <Icon icon={EqualIcon} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={label + t.copy}
                          title={t.copy}
                          onClick={() =>
                            setRows([...rows.slice(0, index + 1), { ...row, key: nextKey }, ...rows.slice(index + 1)])
                          }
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
              <TableCell colSpan={3} className="py-3 pl-3 @max-[670px]:col-span-2 @max-[670px]:pb-0">
                {t.total}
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
          close={() => setPaste(false)}
          add={(entries) => {
            const blank = rows.every((r) => !r.code && !r.debit && !r.credit && !r.memo && !r.aux)
            const next = [...(blank ? [] : rows), ...entries.map((e, i) => editRow(e, nextKey + i))]
            if (next.length < 2) next.push({ key: nextKey + 1, code: '', debit: '', credit: '' })
            setRows(next)
          }}
        />
      )}
    </>
  )
}

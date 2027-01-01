import { remoteFormat, remoteText } from './remote.locale'
import { useState } from 'react'
import { Checkbox, Input, Label } from '@xpert-ai/shadcn-ui'
import { money } from '../domain/ledger.js'
import type { CashCommand } from '../domain/types.js'
import type { FinanceProps } from './view-types'
import { ActionDialog, Choice } from './vouchers.ui'
import { Confirm, tr } from './shared'
import { batchCommand, batchLength, type Row, type BatchField } from './cashbook.model'

export function BatchEditor({
  p,
  account,
  rows,
  submit,
  close
}: {
  p: FinanceProps
  account: string
  rows: Row[]
  submit: (command: CashCommand) => void
  close: () => void
}) {
  const { book, period, locale } = p,
    t = tr(locale)
  const [field, select] = useState<BatchField>('summary')
  const [value, edit] = useState('')
  const [clearParty, clear] = useState(false)
  const [confirm, ask] = useState(false)
  const labels: Record<BatchField, string> = {
    summary: t(...remoteText.analysis.summary),
    category: t(...remoteText.banking.category),
    party: t(...remoteText.cashbook.batch.counterparty),
    delete: t(...remoteText.cashbook.batch.deleteEntries)
  }
  const command = batchCommand(rows, field, value, clearParty)
  const affected =
    field === 'delete' ? rows.length : rows.filter((r) => (r[field] ?? '') !== (clearParty ? '' : value.trim())).length
  const deleting = field === 'delete'
  const transfers = rows.some((r) => r.flow === 'transfer')
  const warning = transfers ? t(...remoteText.cashbook.batch.transfersAffectBothAccounts) : ''
  const location = [book.company, book.name, account, period.id].join(' · ')
  const count = remoteFormat.selectedUnlinked(locale, rows.length)
  const net = money(rows.reduce((n, row) => n + row.income - row.expense, 0))
  return (
    <>
      <ActionDialog
        wide
        title={t(...remoteText.cashbook.batch.batchActions)}
        detail={location}
        close={close}
        cancel={t(...remoteText.app.cancel)}
        disabled={!command}
        action={deleting ? t(...remoteText.cashbook.batch.deleteSelected) : t(...remoteText.cashbook.batch.applyChanges)}
        submit={() => {
          if (!command) return
          if (deleting) ask(true)
          else submit(command)
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <b>{count}</b>
          <span className="tabular-nums">
            {t(...remoteText.cashbook.batch.net)}
            {net}
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <div className="fn-label">
            {t(...remoteText.cashbook.batch.action)}
            <Choice
              label={t(...remoteText.cashbook.batch.action)}
              value={field}
              options={Object.entries(labels)}
              change={(key) => {
                if (key === 'summary' || key === 'category' || key === 'party' || key === 'delete') {
                  select(key)
                  edit('')
                  clear(false)
                }
              }}
            />
          </div>
          {!deleting && (
            <div className="min-w-40 flex-1 space-y-2">
              <Label className="fn-label">
                {t(...remoteText.cashbook.batch.newValue)}
                <Input
                  aria-label={t(...remoteText.cashbook.batch.newValue)}
                  maxLength={batchLength[field]}
                  value={value}
                  disabled={clearParty}
                  onChange={(event) => edit(event.target.value)}
                  placeholder={t(...remoteText.cashbook.batch.enterTheNew) + labels[field]}
                />
              </Label>
              {field === 'party' && (
                <>
                  <Label className="text-xs">
                    <Checkbox checked={clearParty} onCheckedChange={(v) => clear(v === true)} />
                    {t(...remoteText.cashbook.batch.clearCounterparties)}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t(...remoteText.cashbook.batch.accountingDimensionsRemainUnchanged)}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
        <p className="break-words rounded-lg bg-muted/60 px-3 py-2 text-[13px] leading-5" role="status">
          {deleting
            ? remoteFormat.deleteEntries(locale, rows.length)
            : command
              ? remoteFormat.batchFieldChange(locale, affected, labels[field]) +
                (clearParty ? t(...remoteText.cashbook.batch.empty) : value.trim())
              : clearParty || value.trim()
                ? t(...remoteText.cashbook.batch.noChangesToApply)
                : t(...remoteText.cashbook.batch.enterTheNewValueToPreviewChanges)}{' '}
          {warning}
        </p>
        <ul className="max-h-[38vh] divide-y overflow-auto border-y text-[13px]">
          {rows.map((r) => (
            <li key={r.id} className="grid gap-1 py-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="text-xs tabular-nums text-muted-foreground">
                  {r.number} · {r.date} · {r.account} / {r.counter}
                </span>
                <span className="font-medium tabular-nums">{money(r.income - r.expense)}</span>
              </div>
              <p className="break-words">{r.summary}</p>
              {field !== 'summary' && (
                <span className="break-words text-xs text-muted-foreground">
                  {deleting
                    ? [r.category, r.party].filter(Boolean).join(' · ')
                    : labels[field] + ' · ' + (r[field] || '—')}
                </span>
              )}
            </li>
          ))}
        </ul>
      </ActionDialog>
      {confirm && command?.change.type === 'delete' && (
        <Confirm
          locale={locale}
          close={() => ask(false)}
          heading={remoteFormat.confirmDeleteJournal(locale, rows.length)}
          approve={t(...remoteText.cashbook.batch.confirmDeletion)}
          action={() => submit(command)}
        >
          {location} · {t(...remoteText.cashbook.batch.thisCannotBeUndone)} {warning}
        </Confirm>
      )}
    </>
  )
}

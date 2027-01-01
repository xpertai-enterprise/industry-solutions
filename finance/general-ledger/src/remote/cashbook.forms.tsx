import { remoteFormat, remoteText } from './remote.locale'
import { useMemo, useRef, useState } from 'react'
import {
  Button,
  Input,
  Label,
  Textarea,
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
  cn
} from '@xpert-ai/shadcn-ui'
import type { CashCommand, CashInput, CashRecord, Flow } from '../domain/types.js'
import { decimal, manualAccount, money, parseAmount } from '../domain/ledger.js'
import { cashEntries } from '../domain/cash-links.js'
import { duplicateCashDocument, matchingVouchers, reservedCashSource, validateCashInput } from '../domain/cashbook.js'
import type { FinanceProps } from './view-types'
import { AccountPicker, ActionDialog, Choice, Preview } from './vouchers.ui'
import { voucherText } from './vouchers.locale'
import { tr } from './shared'
import { cashFlows, flowLabel, monthBounds, previewCsv, csvLimit, template } from './cashbook.model'

type FormProps = {
  p: FinanceProps
  account: string
  close: () => void
  submit: (c: CashCommand) => void
}
export async function download(p: FinanceProps, content: string, name: string, kind: 'csv' | 'html' = 'csv') {
  try {
    if (p.canExport === false || (p.authorizeExport && !(await p.authorizeExport()))) return
    const url = URL.createObjectURL(new Blob([content], { type: 'text/' + kind + ';charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = [p.book.company, p.book.name, p.period.id, name].join('_').replace(/[\\/:*?"<>|]/g, '_') + '.' + kind
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  } catch {
    p.notify(tr(p.locale)(...remoteText.cashbook.forms.checkBrowserDownloadPermissions))
  }
}
const choicesByDirection: Record<string, Flow[]> = {
  income: ['sales', 'otherIn', 'investIn', 'financeIn'],
  expense: ['vendor', 'staff', 'otherOut', 'investOut', 'financeOut'],
  transfer: ['transfer']
}
export function Editor({ p, account, close, submit, record }: { record?: CashRecord } & FormProps) {
  const { book, period, locale } = p,
    t = tr(locale)
  const dates = monthBounds(period.id)
  // Edit a transfer once, always from the account which originally recorded it.
  const origin = record?.account ?? account
  const [direction, setDirection] = useState(
    record?.flow === 'transfer' ? 'transfer' : record?.expense ? 'expense' : 'income'
  )
  const [inbound, setInbound] = useState(!!record?.income)
  const [amount, changeAmount] = useState(record ? decimal(record.income || record.expense) : '')
  const [date, setDate] = useState(record?.date ?? dates.from)
  const [summary, setSummary] = useState(record?.summary ?? '')
  const [document, setDocument] = useState(record?.document ?? '')
  const [category, setCategory] = useState(record?.category ?? '')
  const [counter, setCounter] = useState(record?.counter ?? '')
  const [party, setParty] = useState(record?.party ?? '')
  const [aux, setAux] = useState(record?.aux ?? '')
  const [flow, setFlow] = useState<Flow>(record?.flow ?? 'sales')
  const transfer = direction === 'transfer'
  const incoming = direction === 'income' || (transfer && inbound)
  const counters = book.accounts.filter((a) => a.code !== origin && manualAccount(a) && !!a.cash === transfer)
  const dimension = counters.find((a) => a.code === counter)?.aux
  const value = parseAmount(amount)
  const input: CashInput = {
    account: origin,
    date,
    summary: summary.trim(),
    category: category.trim() || flowLabel(flow, locale),
    document: document.trim() || undefined,
    party: party.trim() || undefined,
    aux: dimension ? aux.trim() || (dimension === 'department' ? '' : party.trim()) || undefined : undefined,
    counter,
    flow,
    income: incoming ? (value ?? 0) : 0,
    expense: incoming ? 0 : (value ?? 0)
  }
  const error =
    value === null || !value
      ? t(...remoteText.cashbook.forms.enterAPositiveAmountWithAtMostTwoDecimals)
      : duplicateCashDocument(period, input, record?.id)
        ? t(...remoteText.cashbook.forms.duplicateDocumentOnThisAccount)
        : validateCashInput(book, period, input, locale)
  const originName = book.accounts.find((a) => a.code === origin)?.name
  return (
    <ActionDialog
      wide
      title={record ? t(...remoteText.cashbook.forms.editEntry) : t(...remoteText.cashbook.forms.newCashbookEntry)}
      detail={[
        book.company,
        origin + ' ' + originName,
        period.id,
        t(...remoteText.cashbook.forms.ledgerEntryOnlyNoPaymentWillBeSent)
      ].join(' · ')}
      cancel={t(...remoteText.app.cancel)}
      close={close}
      disabled={!!error}
      action={record ? t(...remoteText.cashbook.forms.saveChanges) : t(...remoteText.cashbook.forms.saveEntry)}
      submit={() => {
        if (!error)
          submit(
            record
              ? { type: 'cashEdit', id: record.id, revision: record.revision, record: input }
              : { type: 'cashAdd', records: [input] }
          )
      }}
    >
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {[
          ['income', t(...remoteText.cashbook.forms.receipt)],
          ['expense', t(...remoteText.cashbook.forms.payment)],
          ['transfer', t(...remoteText.cashbook.forms.transfer)]
        ].map(([key, name]) => (
          <Button
            key={key}
            size="sm"
            variant={direction === key ? 'default' : 'ghost'}
            aria-pressed={direction === key}
            onClick={() => {
              if (key === direction) return
              setDirection(key)
              setFlow(choicesByDirection[key][0])
              setCounter('')
              setAux('')
              setCategory('')
              setInbound(false)
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <Label className="fn-label">
          {t(...remoteText.analysis.date)}
          <Input type="date" min={dates.from} max={dates.to} value={date} onChange={(e) => setDate(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t(...remoteText.cashbook.forms.amountCny)}
          <Input inputMode="decimal" value={amount} placeholder="0.00" onChange={(e) => changeAmount(e.target.value)} />
        </Label>
        <Label className="fn-label sm:col-span-2">
          {t(...remoteText.analysis.summary)}
          <Input maxLength={1000} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Label>
        {transfer ? (
          <div className="fn-label">
            {t(...remoteText.cashbook.forms.transferDirection)}
            <Choice
              className="w-full"
              label={t(...remoteText.cashbook.forms.transferDirection)}
              value={inbound ? 'in' : 'out'}
              options={[
                ['out', t(...remoteText.cashbook.forms.outOfThisAccount)],
                ['in', t(...remoteText.cashbook.forms.intoThisAccount)]
              ]}
              change={(s) => setInbound(s === 'in')}
            />
          </div>
        ) : (
          <div className="fn-label">
            {t(...remoteText.cashbook.forms.cashFlowItem)}
            <Choice
              className="w-full"
              label={t(...remoteText.cashbook.forms.cashFlowItem)}
              value={flow}
              options={choicesByDirection[direction].map((f) => [f, flowLabel(f, locale)])}
              change={(s) => {
                const key = cashFlows.find((f) => f === s)
                if (key) setFlow(key)
              }}
            />
          </div>
        )}
        <div className="fn-label">
          {transfer ? t(...remoteText.cashbook.forms.otherCashAccount) : t(...remoteText.cashbook.forms.counterAccount)}
          <AccountPicker
            value={counter}
            options={counters}
            change={(s) => {
              setCounter(s)
              setAux('')
            }}
            label={t(...remoteText.cashbook.forms.counterAccount)}
            prompt={t(...remoteText.cashbook.forms.chooseAccount)}
            empty={t(...remoteText.cashbook.forms.noAvailableAccounts)}
          />
        </div>
        <Label className="fn-label">
          {t(...remoteText.banking.category)}
          <Input
            value={category}
            maxLength={120}
            placeholder={flowLabel(flow, locale)}
            onChange={(e) => setCategory(e.target.value)}
          />
        </Label>
        <Label className="fn-label">
          {t(...remoteText.cashbook.forms.documentNumber)}
          <Input value={document} maxLength={120} onChange={(e) => setDocument(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t(...remoteText.cashbook.batch.counterparty)}
          <Input maxLength={240} value={party} onChange={(e) => setParty(e.target.value)} />
        </Label>
        {dimension && (
          <Label className="fn-label">
            {dimension === 'department'
              ? t(...remoteText.cashbook.forms.department)
              : dimension === 'supplier'
                ? t(...remoteText.cashbook.forms.supplier)
                : t(...remoteText.cashbook.forms.customer)}
            <Input
              maxLength={240}
              value={aux}
              placeholder={dimension === 'department' ? '' : party}
              onChange={(e) => setAux(e.target.value)}
            />
          </Label>
        )}
      </div>
      {transfer && (
        <p className="text-xs text-muted-foreground">
          {t(
            ...remoteText.cashbook.forms.aTransferAppearsOnBothAccountsAndHasZeroNetCashFlow
          )}
        </p>
      )}
      {error ? (
        <p role="status" className="text-xs text-muted-foreground">
          {error}
        </p>
      ) : (
        <div className="rounded-lg bg-muted/50 p-3">
          <b className="mb-1 block text-xs">
            {t(...remoteText.cashbook.forms.previewSelectTheSavedEntryToDraftAVoucher)}
          </b>
          <Preview context={p} entries={cashEntries(input)} />
        </div>
      )}
    </ActionDialog>
  )
}

export function ImportCsv({ p, account, close, submit }: FormProps) {
  const { book, period, locale } = p,
    t = tr(locale)
  const [text, edit] = useState('')
  const [issue, show] = useState('')
  const [busy, setBusy] = useState(false)
  const token = useRef(0)
  const change = (value: string) => {
    token.current++
    setBusy(false)
    show('')
    edit(value)
  }
  async function load(file?: File) {
    if (!file) return
    const rev = ++token.current
    edit('')
    show('')
    setBusy(false)
    if (file.size > csvLimit) return show(t(...remoteText.cashbook.forms.fileExceeds1Mb))
    setBusy(true)
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (token.current === rev) edit(value)
    } catch {
      if (token.current === rev) show(t(...remoteText.cashbook.forms.chooseAUtf8CsvFile))
    } finally {
      if (token.current === rev) setBusy(false)
    }
  }
  const { lines, error } = useMemo(
    () => previewCsv(text, book, period, account, locale),
    [text, book, period, account, locale]
  )
  const bad = lines.filter((row) => row.error).length
  const blocked = !!(busy || issue || error || bad || !lines.length)
  const example = template(locale, [
    period.id + '-01',
    t(...remoteText.cashbook.forms.sampleServiceFee),
    t(...remoteText.cashbook.forms.services),
    t(...remoteText.cashbook.forms.exampleClient),
    '100.00',
    '',
    '5001',
    '',
    flowLabel('sales', locale),
    'EX-001'
  ])
  return (
    <ActionDialog
      wide
      title={t(...remoteText.cashbook.forms.importCashbook)}
      detail={[
        book.company,
        account,
        period.id,
        t(...remoteText.cashbook.forms.entriesPerBatch)
      ].join(' · ')}
      close={close}
      cancel={t(...remoteText.app.cancel)}
      disabled={blocked}
      action={t(...remoteText.banking.forms.confirmImport) + ' (' + lines.length + ')'}
      submit={() => {
        if (!blocked) submit({ type: 'cashAdd', records: lines.map((r) => r.input) })
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t(...remoteText.cashbook.forms.chooseCsvFile)}
          className="min-w-40 flex-1"
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            void load(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => download(p, template(locale), t(...remoteText.cashbook.forms.cashbookTemplate))}
        >
          {t(...remoteText.cashbook.forms.template)}
        </Button>
        <Button size="sm" variant="outline" disabled={!!text || busy} onClick={() => change(example)}>
          {t(...remoteText.cashbook.forms.useExample)}
        </Button>
      </div>
      <Label className="fn-label">
        {t(...remoteText.cashbook.forms.pasteOrEditCsvWithHeaders)}
        <Textarea
          rows={4}
          spellCheck={false}
          className="max-h-44 text-xs"
          value={text}
          placeholder={template(locale).replaceAll('"', '')}
          onChange={(e) => change(e.target.value)}
        />
      </Label>
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          ...remoteText.cashbook.forms.useAccountCodesAndEnterOneAmountPerRowRecordTransfersOnceCashFlowOptions
        )}
        {cashFlows.map((f) => flowLabel(f, locale)).join(' · ')}
      </p>
      {(error || issue) && (
        <p role="alert" className="text-sm text-destructive">
          {issue || error}
        </p>
      )}
      {!!lines.length && (
        <>
          <div className="flex flex-wrap gap-2 text-xs tabular-nums">
            <span className={bad ? 'text-destructive' : 'text-primary'}>
              {bad ? remoteFormat.invalidCashRows(locale, bad) : t(...remoteText.cashbook.forms.allValid)}
            </span>
            {!bad &&
              (['income', 'expense'] as const).map((key) => (
                <span key={key}>
                  {key === 'income' ? t(...remoteText.cashbook.forms.receiptsPrefix) : t(...remoteText.cashbook.forms.paymentsPrefix)}
                  {money(lines.reduce((a, r) => a + r.input[key], 0))}
                </span>
              ))}
          </div>
          <div className="max-h-56 overflow-auto rounded-lg border">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  {[
                    t(...remoteText.cashbook.forms.row),
                    t(...remoteText.cashbook.forms.dateRef),
                    t(...remoteText.cashbook.forms.summaryAccount),
                    t(...remoteText.cashbook.forms.amount),
                    t(...remoteText.cashbook.forms.check)
                  ].map((s) => (
                    <TableHead key={s}>{s}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map(({ line, input: r, error }) => (
                  <TableRow key={line}>
                    <TableCell>{line}</TableCell>
                    <TableCell>
                      {r.date}
                      <span className="block">{r.document}</span>
                    </TableCell>
                    <TableCell className="max-w-44 break-words">
                      {r.summary}
                      <span className="block">{r.counter} {r.aux}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{money(r.income - r.expense)}</TableCell>
                    <TableCell className={error ? 'min-w-28 text-destructive' : 'text-primary'}>
                      {error || t(...remoteText.cashbook.forms.valid)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </ActionDialog>
  )
}

export function LinkVoucher({ p, record, submit, close }: Omit<FormProps, 'account'> & { record: CashRecord }) {
  const { book, period, locale } = p,
    t = tr(locale)
  const choices = matchingVouchers(book, period, record)
  const [selected, set] = useState('')
  return (
    <ActionDialog
      title={t(...remoteText.cashbook.forms.linkAnExistingVoucher)}
      detail={[record.number, record.date, record.summary, money(record.income || record.expense)].join(' · ')}
      cancel={t(...remoteText.app.cancel)}
      close={close}
      disabled={!selected}
      action={t(...remoteText.cashbook.forms.linkVoucher)}
      submit={() => {
        if (selected) submit({ type: 'cashLink', id: record.id, voucherId: selected })
      }}
    >
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          ...remoteText.cashbook.forms.matchesRequireTheSameDateAccountsAmountsDimensionsAndCashFlowLinkingAPostedVoucherMergesItsAutomaticRow
        )}
      </p>
      {!choices.length && (
        <p className="rounded-lg bg-muted/60 p-4 text-sm">
          {reservedCashSource(book, period, record)
            ? t(
                ...remoteText.cashbook.forms.documentAlreadyUsedCheckTheOriginalPeriodDateAccountsAmountsAndDimensionsDoNotRegisterAnAutomaticCashRowTwice
              )
            : t(
                ...remoteText.cashbook.forms.noMatchCheckEntryDetailsOrSelectItOnTheListToCreateADraft
              )}
        </p>
      )}
      {choices.map((v) => (
        <div
          key={v.id}
          className={cn('space-y-2 rounded-lg border p-3', selected === v.id && 'border-primary bg-primary/5')}
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <b className="text-sm">
              {v.number ?? t(...remoteText.cashbook.forms.unnumbered)} · {voucherText[locale][v.status]}
            </b>
            <Button
              size="sm"
              variant={selected === v.id ? 'default' : 'outline'}
              aria-pressed={selected === v.id}
              onClick={() => set(v.id)}
            >
              {selected === v.id ? t(...remoteText.cashbook.forms.selected) : t(...remoteText.banking.select)}
            </Button>
          </div>
          <p className="break-words text-sm">{v.summary}</p>
          <p className="break-words text-xs text-muted-foreground">{v.evidence}</p>
          <Preview context={p} entries={v.entries} />
        </div>
      ))}
    </ActionDialog>
  )
}

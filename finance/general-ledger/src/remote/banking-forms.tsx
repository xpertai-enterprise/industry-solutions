import { remoteFormat, remoteText } from './remote.locale'
import { useQuote } from './banking-fx'
import { useMemo, useState } from 'react'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea
} from '@xpert-ai/shadcn-ui'
import { ActionDialog } from './vouchers.ui'
import { Choose, tr } from './shared'
import { decimal, balances, money } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import {
  bankCurrencies,
  bankFields,
  bankingSchema,
  importPreview,
  type BankingCommand,
  type BankContext,
  type BankAccount,
  type BankField,
  type BankMapping,
  type BankProvider
} from '../domain/banking.js'
import {
  bankFileLimit,
  parseFile,
  defaultMapping,
  mappedRows,
  exampleStatement,
  bankHeaders,
  enteredAmount
} from './banking-import'
import type { FinanceProps } from './view-types'

export type BankOperation = BankingCommand['op']
export type BankSubmit = (op: BankOperation) => Promise<boolean>
export type Base = { p: FinanceProps; ctx: BankContext; send: BankSubmit; busy: boolean; writable: boolean }
export type AccountView = Base & { account: BankAccount }
export function OpenAccount({ p, ctx, send, close, busy }: Base & { close: () => void }) {
  const t = tr(p.locale)
  const options = balances(p.book, p.period).filter((r) => r.account.cash && r.account.category === 'asset')
  const [type, setType] = useState<'bank' | 'cash'>('bank')
  const [code, setCode] = useState(
    options.find((r) => r.account.code === '1002')?.account.code ?? options[0]?.account.code ?? ''
  )
  const [name, setName] = useState(''),
    [bank, setBank] = useState(''),
    [tail, setTail] = useState('')
  const first = p.period.id + '-01'
  const [start, setStart] = useState(first)
  const [opening, setOpening] = useState('')
  const current = ctx.mapped.find((m) => m.code === code)
  const initial = current ? current.difference : (options.find((r) => r.account.code === code)?.opening ?? 0)
  const allowed = (!current || current.first === p.period.id) && first === start
  const amount = allowed ? enteredAmount(opening) : 0
  const [currency, setCurrency] = useState<(typeof bankCurrencies)[number]>('CNY')
  const quote = useQuote(p, currency, amount)
  const enabled =
    quote.base !== null &&
    !!name.trim() &&
    !!code &&
    !!start &&
    amount !== null &&
    (type === 'cash' || (!!bank.trim() && /^\d{4}$/.test(tail)))
  return (
    <ActionDialog
      title={t(...remoteText.banking.forms.newAccount)}
      detail={t(
        ...remoteText.banking.forms.allocateExistingGlBalancesWithoutCreatingEntriesReconcileEachAccountSeparately
      )}
      cancel={t(...remoteText.app.cancel)}
      close={close}
      action={t(...remoteText.banking.forms.openAccount)}
      disabled={busy || !enabled}
      submit={() =>
        send({
          kind: 'open',
          type,
          name,
          bank: type === 'bank' ? bank : '',
          tail: type === 'bank' ? tail : '',
          code,
          start,
          currency,
          fx: quote.fx,
          opening: amount ?? 0
        })
      }
    >
      <div className="bn-form">
        <div className="fn-label">
          {t(...remoteText.banking.forms.accountType)}
          <Choose
            label={t(...remoteText.banking.forms.accountType)}
            value={type}
            choices={[
              ['bank', t(...remoteText.banking.forms.bank)],
              ['cash', t(...remoteText.banking.forms.cashBox)]
            ]}
            change={(v) => {
              setType(v === 'cash' ? 'cash' : 'bank')
              setOpening('')
              const code = v === 'cash' ? '1001' : '1002'
              if (options.some((r) => r.account.code === code)) setCode(code)
            }}
          />
        </div>
        <div className="fn-label">
          {t(...remoteText.banking.forms.glCode)}
          <Choose
            label={t(...remoteText.banking.forms.glCode)}
            value={code}
            choices={options.map((r) => [r.account.code, r.account.code + ' ' + r.account.name])}
            change={(v) => {
              setCode(v)
              setOpening('')
            }}
          />
        </div>
        <Label className="fn-label">
          {t(...remoteText.banking.forms.accountName)}
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </Label>
        <Label className="fn-label">
          {t(...remoteText.banking.forms.startDate)}
          <Input
            type="date"
            min={first}
            max={monthEnd(p.period.id)}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </Label>
        {type === 'bank' && (
          <>
            <Label className="fn-label">
              {t(...remoteText.banking.forms.bankName)}
              <Input value={bank} onChange={(e) => setBank(e.target.value)} maxLength={80} />
            </Label>
            <Label className="fn-label">
              {t(...remoteText.banking.forms.last4Digits)}
              <Input
                inputMode="numeric"
                maxLength={4}
                placeholder={t(...remoteText.banking.forms.fourDigitsOnly)}
                value={tail}
                onChange={(e) => setTail(e.target.value)}
              />
            </Label>
          </>
        )}
        <Label className="fn-label">
          {t(...remoteText.banking.forms.currency)}
          <Choose
            label={t(...remoteText.banking.forms.currency)}
            choices={bankCurrencies.map((c) => [c, c])}
            value={currency}
            change={(v) => {
              setCurrency(bankCurrencies.find((c) => c === v) ?? 'CNY')
              setOpening('')
            }}
          />
        </Label>
        <Label className="fn-label">
          {remoteFormat.openingBalance(p.locale, currency)}
          <Input
            inputMode="decimal"
            value={allowed ? opening : '0.00'}
            disabled={!allowed}
            onChange={(e) => setOpening(e.target.value)}
          />
        </Label>
        <div className="fn-label">
          {t(...remoteText.banking.forms.unallocated)}
          <Button
            variant="outline"
            disabled={!allowed || currency !== 'CNY'}
            onClick={() => setOpening(decimal(initial))}
          >
            {t(...remoteText.banking.forms.use)}
            {money(initial)}
          </Button>
        </div>
        {quote.fields}
      </div>
      <p className="bn-hint">
        {t(
          ...remoteText.banking.forms.splitOpeningAmountsAcrossAccountsAsApplicableOnlyInitialMonthAccountsActiveOnDayOneMayShareOpeningBalances
        )}
      </p>
    </ActionDialog>
  )
}
const providers: Record<BankProvider, [string, string]> = {
  bank: ['银行', 'Bank'],
  alipay: ['支付宝', 'Alipay'],
  wechat: ['微信', 'WeChat'],
  wecom: ['企微', 'WeCom'],
  ledger: ['明细账', 'Ledger file']
}
export function providerName(value: BankProvider, p: FinanceProps) {
  return tr(p.locale)(...providers[value])
}
export function ImportDialog({ p, ctx, account, send, close, busy }: AccountView & { close: () => void }) {
  const t = tr(p.locale)
  const [text, setText] = useState(''),
    [name, setName] = useState(''),
    [provider, setProvider] = useState<BankProvider>('bank')
  const [mapping, map] = useState<BankMapping>({})
  const file = useMemo(() => parseFile(text), [text])
  function update(input: string, name: string) {
    setName(name)
    setText(input)
    map(defaultMapping(parseFile(input)?.header ?? [], provider))
  }
  const mapped = file ? mappedRows(file, mapping, p.locale, provider) : null
  const op = {
    kind: 'import' as const,
    accountId: account.id,
    provider,
    file: name || t(...remoteText.banking.forms.pastedData),
    rows: mapped?.rows ?? [],
    mapping
  }
  const preview = mapped?.rows.length ? importPreview(ctx, p.period, op, p.locale) : null
  const error = !text
    ? ''
    : !file
      ? t(
          ...remoteText.banking.forms.useUtf8Gb18030CsvOrTabSeparatedDataWithAHeaderLimit500RowsAnd512Kb
        )
      : mapped?.error ||
        preview?.error ||
        (!bankingSchema.safeParse({ type: 'banking', op }).success
          ? t(...remoteText.banking.forms.checkTheFilenameAndMapping)
          : '')
  const rows = preview?.rows ?? []
  const duplicates = rows.filter((r) => r.duplicateOf).length
  const pending = rows.filter((r) => !r.duplicateOf && r.currency !== account.currency).length
  return (
    <ActionDialog
      title={t(...remoteText.banking.forms.importStatement)}
      detail={
        account.name +
        ' · ' +
        t(
          ...remoteText.banking.forms.forReconciliationOnlyNoCashbookEntriesOrPostingsWillBeCreated
        )
      }
      wide
      cancel={t(...remoteText.app.cancel)}
      close={close}
      action={t(...remoteText.banking.forms.confirmImport) + ' (' + (rows.length - duplicates) + ')'}
      disabled={busy || !!error || !rows.length}
      submit={() => send(op)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Choose
          label={t(...remoteText.banking.forms.source)}
          choices={(Object.keys(providers) as BankProvider[]).map((k) => [k, providerName(k, p)])}
          value={provider}
          change={(v) => {
            if (Object.hasOwn(providers, v)) {
              setProvider(v as BankProvider)
              if (file) map(defaultMapping(file.header, v as BankProvider))
            }
          }}
        />
        <Input
          className="min-w-0 flex-1 basis-48"
          aria-label={t(...remoteText.banking.forms.statementFile)}
          type="file"
          accept=".csv,.tsv,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            if (f.size > bankFileLimit) {
              update('', '')
              p.notify(t(...remoteText.banking.forms.fileExceeds512Kb))
              return
            }
            try {
              const blob = await f.arrayBuffer()
              let content: string
              try {
                content = new TextDecoder('utf-8', { fatal: true }).decode(blob)
              } catch {
                content = new TextDecoder('gb18030', { fatal: true }).decode(blob)
              }
              update(content, f.name)
            } catch {
              update('', '')
              p.notify(t(...remoteText.banking.forms.useUtf8Gb18030Encoding))
            }
          }}
        />
        <Button
          variant="outline"
          onClick={() =>
            update(
              account.currency === 'CNY'
                ? exampleStatement(p.period.id, p.locale)
                : 'Date,Transaction,Amount,Currency,Rate,Rate source,Category\n' +
                    p.period.id +
                    '-' +
                    (account.start.startsWith(p.period.id) ? account.start.slice(8) : '01') +
                    ',FX-' +
                    p.period.id +
                    ',100.00,' +
                    account.currency +
                    ',7.2,demo,' +
                    t(...remoteText.banking.forms.sales),
              'demo.csv'
            )
          }
        >
          {t(...remoteText.banking.forms.fillExample)}
        </Button>
      </div>
      <Textarea
        aria-label={t(...remoteText.banking.forms.statementText)}
        className="h-24 resize-y text-xs"
        placeholder={t(...remoteText.banking.forms.dateTransactionAmountCurrencyTypeSummary)}
        value={text}
        onChange={(e) => update(e.target.value, '')}
      />
      <p className="bn-hint">
        {t(
          ...remoteText.banking.forms.removeFilePreamblesAndVerifyColumnsReceiptsArePositiveAndPaymentsNegativeMissingCurrencyDefaultsToCnyFxRequiresCurrencyRateCnyPerUnitAndRateSourceRetainTypesForFeesRefundsAndReversals
        )}
      </p>
      {file && (
        <Collapsible className="bn-details" defaultOpen={!!mapped?.error}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="h-auto w-full justify-start rounded-none p-0 text-left">
              {t(...remoteText.banking.forms.columnMapping)} · {file.header.length}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="bn-form mt-3">
              {bankFields.map((key: BankField) => (
                <Label className="fn-label" key={key}>
                  {t(...bankHeaders[key])}
                  <Select
                    value={mapping[key] ?? '__unmapped__'}
                    onValueChange={(value) => {
                      const next = { ...mapping }
                      if (value === '__unmapped__') delete next[key]
                      else next[key] = value
                      map(next)
                    }}
                  >
                    <SelectTrigger aria-label={t(...bankHeaders[key])}>
                      <SelectValue placeholder={t(...remoteText.banking.forms.unmapped)} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__unmapped__">{t(...remoteText.banking.forms.unmapped)}</SelectItem>
                      {file.header.map((n) => (
                        <SelectItem value={n} key={n}>
                          {n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Label>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : (
        rows.length > 0 && (
          <>
            <p className="text-sm font-medium">
              {t(...remoteText.banking.forms.preview)} {rows.length} · {t(...remoteText.banking.forms.duplicates)} {duplicates} ·{' '}
              {t(...remoteText.banking.forms.wrongCurrency)} {pending}
            </p>
            <div className="bn-scroll max-h-44">
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      t(...remoteText.banking.forms.row),
                      t(...remoteText.analysis.date),
                      t(...remoteText.banking.forms.reference),
                      t(...remoteText.banking.forms.amount),
                      t(...remoteText.banking.forms.status)
                    ].map((h) => (
                      <TableHead key={h}>{h}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.row}>
                      <TableCell>{r.row}</TableCell>
                      <TableCell>{r.date}</TableCell>
                      <TableCell>{r.transaction}</TableCell>
                      <TableCell>
                        {r.currency} {decimal(r.amount)} {r.fx && ' × ' + r.fx.rate + ' · ' + r.fx.source}
                      </TableCell>
                      <TableCell>
                        {r.duplicateOf
                          ? t(...remoteText.banking.forms.duplicate) + r.duplicateOf
                          : r.currency !== account.currency
                            ? t(...remoteText.banking.forms.pending)
                            : t(...remoteText.banking.forms.ready)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )
      )}
    </ActionDialog>
  )
}

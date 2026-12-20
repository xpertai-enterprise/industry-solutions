import { useQuote } from './banking-fx'
import { useMemo, useState } from 'react'
import { Button, Input, Textarea } from '@xpert-ai/shadcn-ui'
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
      title={t('新增资金账户', 'New account')}
      detail={t(
        '每户独立对账。分配期初只确定已有总账余额的归属，不会生成分录。',
        'Allocate existing GL balances without creating entries. Reconcile each account separately.'
      )}
      cancel={t('取消', 'Cancel')}
      close={close}
      action={t('启用账户', 'Open account')}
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
          {t('账户类型', 'Account type')}
          <Choose
            label={t('账户类型', 'Account type')}
            value={type}
            choices={[
              ['bank', t('银行账户', 'Bank')],
              ['cash', t('现金箱', 'Cash box')]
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
          {t('资金科目', 'GL code')}
          <Choose
            label={t('资金科目', 'GL code')}
            value={code}
            choices={options.map((r) => [r.account.code, r.account.code + ' ' + r.account.name])}
            change={(v) => {
              setCode(v)
              setOpening('')
            }}
          />
        </div>
        <label className="fn-label">
          {t('账户名称', 'Account name')}
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        </label>
        <label className="fn-label">
          {t('启用日期', 'Start date')}
          <Input
            type="date"
            min={first}
            max={monthEnd(p.period.id)}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        {type === 'bank' && (
          <>
            <label className="fn-label">
              {t('开户行', 'Bank name')}
              <Input value={bank} onChange={(e) => setBank(e.target.value)} maxLength={80} />
            </label>
            <label className="fn-label">
              {t('账号尾号', 'Last 4 digits')}
              <Input
                inputMode="numeric"
                maxLength={4}
                placeholder={t('仅填 4 位', 'Four digits only')}
                value={tail}
                onChange={(e) => setTail(e.target.value)}
              />
            </label>
          </>
        )}
        <label className="fn-label">
          {t('币种', 'Currency')}
          <Choose
            label={t('币种', 'Currency')}
            choices={bankCurrencies.map((c) => [c, c])}
            value={currency}
            change={(v) => {
              setCurrency(bankCurrencies.find((c) => c === v) ?? 'CNY')
              setOpening('')
            }}
          />
        </label>
        <label className="fn-label">
          {t('分配期初余额（' + currency + '）', 'Opening balance (' + currency + ')')}
          <Input
            inputMode="decimal"
            value={allowed ? opening : '0.00'}
            disabled={!allowed}
            onChange={(e) => setOpening(e.target.value)}
          />
        </label>
        <div className="fn-label">
          {t('科目待分配', 'Unallocated')}
          <Button
            variant="outline"
            disabled={!allowed || currency !== 'CNY'}
            onClick={() => setOpening(decimal(initial))}
          >
            {t('填入 ', 'Use ')}
            {money(initial)}
          </Button>
        </div>
        {quote.fields}
      </div>
      <p className="bn-hint">
        {t(
          '同一科目有多户时，请按实际归属拆分期初。从首次管理月的 1 日起可分配期初，之后的增减通过凭证处理。',
          'Split opening amounts across accounts as applicable. Only initial-month accounts active on day one may share opening balances.'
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
    file: name || t('粘贴内容', 'Pasted data'),
    rows: mapped?.rows ?? [],
    mapping
  }
  const preview = mapped?.rows.length ? importPreview(ctx, p.period, op, p.locale) : null
  const error = !text
    ? ''
    : !file
      ? t(
          '请使用 UTF-8 / GB18030 CSV 或带表头的制表符数据，最多 500 行、512 KB。',
          'Use UTF-8 / GB18030 CSV or tab-separated data with a header. Limit 500 rows and 512 KB.'
        )
      : mapped?.error ||
        preview?.error ||
        (!bankingSchema.safeParse({ type: 'banking', op }).success
          ? t('请核对文件名和列映射', 'Check the filename and mapping')
          : '')
  const rows = preview?.rows ?? []
  const duplicates = rows.filter((r) => r.duplicateOf).length
  const pending = rows.filter((r) => !r.duplicateOf && r.currency !== account.currency).length
  return (
    <ActionDialog
      title={t('导入外部流水', 'Import statement')}
      detail={
        account.name +
        ' · ' +
        t(
          '仅建立对账依据，不会写入日记账或自动记账。',
          'For reconciliation only. No cashbook entries or postings will be created.'
        )
      }
      wide
      cancel={t('取消', 'Cancel')}
      close={close}
      action={t('确认导入', 'Import') + ' (' + (rows.length - duplicates) + ')'}
      disabled={busy || !!error || !rows.length}
      submit={() => send(op)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Choose
          label={t('来源', 'Source')}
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
          aria-label={t('选择流水文件', 'Statement file')}
          type="file"
          accept=".csv,.tsv,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            if (f.size > bankFileLimit) {
              update('', '')
              p.notify(t('文件超过 512 KB', 'File exceeds 512 KB'))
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
              p.notify(t('请使用 UTF-8 / GB18030 编码', 'Use UTF-8 / GB18030 encoding'))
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
                    t('销售', 'Sales'),
              'demo.csv'
            )
          }
        >
          {t('填入示例', 'Fill example')}
        </Button>
      </div>
      <Textarea
        aria-label={t('粘贴流水', 'Statement text')}
        className="h-24 resize-y text-xs"
        placeholder={t('日期,交易号,金额,币种,交易类型,摘要', 'Date,Transaction,Amount,Currency,Type,Summary')}
        value={text}
        onChange={(e) => update(e.target.value, '')}
      />
      <p className="bn-hint">
        {t(
          '请去除来源文件说明行，核对列名。收入为正，支出为负。缺币种列按人民币。外币需填币种、汇率和汇率来源，每单位折人民币。退款、手续费和冲正需保留交易类型。',
          'Remove file preambles and verify columns. Receipts are positive and payments negative. Missing currency defaults to CNY. FX requires Currency, Rate (CNY per unit) and Rate source. Retain types for fees, refunds and reversals.'
        )}
      </p>
      {file && (
        <details className="bn-details" open={!!mapped?.error}>
          <summary>
            {t('调整列映射', 'Column mapping')} · {file.header.length}
          </summary>
          <div className="bn-form mt-3">
            {bankFields.map((key: BankField) => (
              <label className="fn-label" key={key}>
                {t(...bankHeaders[key])}
                <select
                  value={mapping[key] ?? ''}
                  onChange={(e) => {
                    const next = { ...mapping }
                    if (e.target.value) next[key] = e.target.value
                    else delete next[key]
                    map(next)
                  }}
                >
                  <option value="">{t('未选择', 'Unmapped')}</option>
                  {file.header.map((n) => (
                    <option value={n} key={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
      )}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : (
        rows.length > 0 && (
          <>
            <p className="text-sm font-medium">
              {t('预览', 'Preview')} {rows.length} · {t('重复', 'Duplicates')} {duplicates} ·{' '}
              {t('币种不符', 'Wrong currency')} {pending}
            </p>
            <div className="bn-scroll max-h-44">
              <table>
                <thead>
                  <tr>
                    {[
                      t('源行', 'Row'),
                      t('日期', 'Date'),
                      t('交易号', 'Reference'),
                      t('金额', 'Amount'),
                      t('状态', 'Status')
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td>
                      <td>{r.date}</td>
                      <td>{r.transaction}</td>
                      <td>
                        {r.currency} {decimal(r.amount)} {r.fx && ' × ' + r.fx.rate + ' · ' + r.fx.source}
                      </td>
                      <td>
                        {r.duplicateOf
                          ? t('重复 ', 'Duplicate ') + r.duplicateOf
                          : r.currency !== account.currency
                            ? t('待处理', 'Pending')
                            : t('可导入', 'Ready')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      )}
    </ActionDialog>
  )
}

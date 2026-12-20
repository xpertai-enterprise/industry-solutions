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
    p.notify(tr(p.locale)('无法下载，请检查浏览器下载权限。', 'Check browser download permissions.'))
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
      ? t('请输入正数，金额最多两位小数。', 'Enter a positive amount with at most two decimals.')
      : duplicateCashDocument(period, input, record?.id)
        ? t('该账户本期单据号已存在。', 'Duplicate document on this account.')
        : validateCashInput(book, period, input, locale)
  const originName = book.accounts.find((a) => a.code === origin)?.name
  return (
    <ActionDialog
      wide
      title={record ? t('修改日记账', 'Edit entry') : t('新增日记账', 'New cashbook entry')}
      detail={[
        book.company,
        origin + ' ' + originName,
        period.id,
        t('仅登记账务，不发起支付。', 'Ledger entry only. No payment will be sent.')
      ].join(' · ')}
      cancel={t('取消', 'Cancel')}
      close={close}
      disabled={!!error}
      action={record ? t('保存修改', 'Save changes') : t('保存日记账', 'Save entry')}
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
          ['income', t('收入', 'Receipt')],
          ['expense', t('支出', 'Payment')],
          ['transfer', t('转账', 'Transfer')]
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
          {t('日期', 'Date')}
          <Input type="date" min={dates.from} max={dates.to} value={date} onChange={(e) => setDate(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t('金额（元）', 'Amount (CNY)')}
          <Input inputMode="decimal" value={amount} placeholder="0.00" onChange={(e) => changeAmount(e.target.value)} />
        </Label>
        <Label className="fn-label sm:col-span-2">
          {t('摘要', 'Summary')}
          <Input maxLength={1000} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Label>
        {transfer ? (
          <div className="fn-label">
            {t('转账方向', 'Transfer direction')}
            <Choice
              className="w-full"
              label={t('转账方向', 'Transfer direction')}
              value={inbound ? 'in' : 'out'}
              options={[
                ['out', t('本账户转出', 'Out of this account')],
                ['in', t('转入本账户', 'Into this account')]
              ]}
              change={(s) => setInbound(s === 'in')}
            />
          </div>
        ) : (
          <div className="fn-label">
            {t('现金流项目', 'Cash flow item')}
            <Choice
              className="w-full"
              label={t('现金流项目', 'Cash flow item')}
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
          {transfer ? t('对方资金账户', 'Other cash account') : t('对方科目', 'Counter account')}
          <AccountPicker
            value={counter}
            options={counters}
            change={(s) => {
              setCounter(s)
              setAux('')
            }}
            label={t('对方科目', 'Counter account')}
            prompt={t('选择科目', 'Choose account')}
            empty={t('无可用科目', 'No available accounts')}
          />
        </div>
        <Label className="fn-label">
          {t('收支类别', 'Category')}
          <Input
            value={category}
            maxLength={120}
            placeholder={flowLabel(flow, locale)}
            onChange={(e) => setCategory(e.target.value)}
          />
        </Label>
        <Label className="fn-label">
          {t('单据号', 'Document number')}
          <Input value={document} maxLength={120} onChange={(e) => setDocument(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t('往来单位', 'Counterparty')}
          <Input maxLength={240} value={party} onChange={(e) => setParty(e.target.value)} />
        </Label>
        {dimension && (
          <Label className="fn-label">
            {dimension === 'department'
              ? t('辅助核算 · 部门', 'Department')
              : dimension === 'supplier'
                ? t('辅助核算 · 供应商', 'Supplier')
                : t('辅助核算 · 客户', 'Customer')}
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
            '一次登记同步显示在两个资金账户，内部划转不计入现金净流量。',
            'A transfer appears on both accounts and has zero net cash flow.'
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
            {t('分录预览 · 保存后可勾选制证', 'Preview · select the saved entry to draft a voucher')}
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
    if (file.size > csvLimit) return show(t('文件超过 1 MB。', 'File exceeds 1 MB.'))
    setBusy(true)
    try {
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (token.current === rev) edit(value)
    } catch {
      if (token.current === rev) show(t('读取失败，请选择 UTF-8 编码的 CSV。', 'Choose a UTF-8 CSV file.'))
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
    t('示例服务收入', 'Sample service fee'),
    t('服务费', 'Services'),
    t('示例客户', 'Example client'),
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
      title={t('导入日记账', 'Import cashbook')}
      detail={[
        book.company,
        account,
        period.id,
        t('一次导入 1–500 笔。全部通过后才可保存。', '1–500 entries per batch. Resolve all errors first.')
      ].join(' · ')}
      close={close}
      cancel={t('取消', 'Cancel')}
      disabled={blocked}
      action={t('确认导入', 'Import') + ' (' + lines.length + ')'}
      submit={() => {
        if (!blocked) submit({ type: 'cashAdd', records: lines.map((r) => r.input) })
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('选择 CSV 文件', 'Choose CSV file')}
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
          onClick={() => download(p, template(locale), t('日记账导入模板', 'Cashbook template'))}
        >
          {t('下载模板', 'Template')}
        </Button>
        <Button size="sm" variant="outline" disabled={!!text || busy} onClick={() => change(example)}>
          {t('填入示例', 'Use example')}
        </Button>
      </div>
      <Label className="fn-label">
        {t('粘贴或修正 CSV（含表头）', 'Paste or edit CSV with headers')}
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
          '对方科目填编码。收入和支出只填一项，转账只录一端。现金流项目可填',
          'Use account codes and enter one amount per row. Record transfers once. Cash flow options: '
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
              {bad ? t(bad + ' 笔有误', bad + ' invalid') : t('全部通过', 'All valid')}
            </span>
            {!bad &&
              (['income', 'expense'] as const).map((key) => (
                <span key={key}>
                  {key === 'income' ? t('收入 ', 'Receipts ') : t('支出 ', 'Payments ')}
                  {money(lines.reduce((a, r) => a + r.input[key], 0))}
                </span>
              ))}
          </div>
          <div className="max-h-56 overflow-auto rounded-lg border">
            <Table className="text-xs">
              <TableHeader>
                <TableRow>
                  {[
                    t('行', 'Row'),
                    t('日期 / 单据号', 'Date / Ref.'),
                    t('摘要 / 对方科目', 'Summary / Account'),
                    t('收支', 'Amount'),
                    t('校验', 'Check')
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
                      <br />
                      {r.document}
                    </TableCell>
                    <TableCell className="max-w-44 break-words">
                      {r.summary}
                      <br />
                      {r.counter} {r.aux}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{money(r.income - r.expense)}</TableCell>
                    <TableCell className={error ? 'min-w-28 text-destructive' : 'text-primary'}>
                      {error || t('通过', 'Valid')}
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
      title={t('关联已有凭证', 'Link an existing voucher')}
      detail={[record.number, record.date, record.summary, money(record.income || record.expense)].join(' · ')}
      cancel={t('取消', 'Cancel')}
      close={close}
      disabled={!selected}
      action={t('确认关联', 'Link voucher')}
      submit={() => {
        if (selected) submit({ type: 'cashLink', id: record.id, voucherId: selected })
      }}
    >
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          '仅列出日期、科目、借贷、辅助项及现金流一致的可关联凭证。关联已记账凭证时，自动列示的记录会合并，避免重复统计。',
          'Matches require the same date, accounts, amounts, dimensions and cash flow. Linking a posted voucher merges its automatic row.'
        )}
      </p>
      {!choices.length && (
        <p className="rounded-lg bg-muted/60 p-4 text-sm">
          {reservedCashSource(book, period, record)
            ? t(
                '单据号已用于业务单据或子账。请核对原凭证的期间、日期、科目、金额与辅助项。已自动列示的收付无需重复登记。',
                'Document already used. Check the original period, date, accounts, amounts and dimensions. Do not register an automatic cash row twice.'
              )
            : t(
                '没有匹配凭证。可核对登记内容，或返回清单勾选生成凭证。',
                'No match. Check entry details or select it on the list to create a draft.'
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
              {v.number ?? t('未编号', 'Unnumbered')} · {voucherText[locale][v.status]}
            </b>
            <Button
              size="sm"
              variant={selected === v.id ? 'default' : 'outline'}
              aria-pressed={selected === v.id}
              onClick={() => set(v.id)}
            >
              {selected === v.id ? t('已选', 'Selected') : t('选择', 'Select')}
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

import { useState } from 'react'
import { Button, Checkbox, Input, Label, Textarea } from '@xpert-ai/shadcn-ui'
import { money, decimal } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import {
  payrollBasis,
  previewSubledger,
  supplementChoices,
  voucherOf,
  type SubledgerRecord
} from '../domain/subledger.js'
import { ActionDialog, Preview } from './vouchers.ui'
import { Choose, usePending } from './shared'
import { fields, formDefaults, labels, parseForm, parseInvoice, type Action, type Values } from './subledger.model'
import type { FinanceProps } from './view-types'

export function RecordEditor({
  p,
  kind,
  root,
  close,
  saved
}: {
  p: FinanceProps
  kind: Action
  root?: SubledgerRecord
  close: () => void
  saved: (id: string) => void
}) {
  const { book, period, locale } = p
  const { action, t } = labels(p)
  const [values, setValues] = useState<Values>(() => formDefaults(p, kind, root))
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [raw, setRaw] = useState('')
  const [issue, setIssue] = useState('')
  const [expand, setExpand] = useState(false)
  const [side, setSide] = useState<'sale' | 'purchase'>(kind === 'issue' ? 'sale' : 'purchase')
  usePending(dirty)
  const update = (data: Values) => {
    setDirty(true)
    setValues((prev) => ({ ...prev, ...data }))
    setIssue('')
  }
  const choices = kind === 'supplement' ? supplementChoices(book, period) : []
  const invoice = ['expense', 'issue', 'supplement'].includes(kind)
  const parsed = parseForm(p, kind, values, root)
  const preview = parsed.success ? previewSubledger(book, period, parsed.data, locale) : undefined
  const linked = preview?.ok ? voucherOf(book, preview.row) : undefined
  const form = fields(p, kind)
  const save = async () => {
    if (!parsed.success || !preview?.ok || busy) return
    setBusy(true)
    try {
      if (await p.run({ type: 'subledger', op: { kind: 'record', event: parsed.data } })) saved(preview.row.id)
    } finally {
      setBusy(false)
    }
  }
  const importInvoice = (text: string) => {
    const parsed = parseInvoice(text, side)
    if (!parsed) {
      setIssue(
        t(
          '无法读取单张发票，或金额勾稽不符。请核对示例格式、日期与价税字段。',
          'Check the single invoice format, date and tax totals.'
        )
      )
      return
    }
    if (kind === 'supplement' && parsed.party !== values.party) {
      setIssue(t('购销方与所选原凭证不一致', 'Party differs from the selected voucher'))
      return
    }
    update(parsed)
    setExpand(false)
    setRaw('')
  }
  const example = JSON.stringify({
    invoiceNumber: 'FP-001',
    buyer: t('客户甲', 'Customer A'),
    seller: t('供应商乙', 'Vendor B'),
    date: monthEnd(period.id),
    gross: '106.00',
    tax: '6.00',
    net: '100.00'
  })
  const hints: Partial<Record<Action, string>> = {
    issue: t(
      '仅用于尚未确认的赊销。已有收入用关联补票，以免重复确认。',
      'Use only for a new credit sale. Attach late invoices to prior revenue.'
    ),
    expense: t(
      '按含税总额计管理费用与其他应付款，不抵扣进项。',
      'Gross administration expense against other payables. No input tax credit.'
    ),
    supplement: t(
      '核对已记账往来凭证，可分批补票。仅登记票据依据，不改变收入或税额。',
      'Allocate against a posted receivable or payable. No new journal or tax adjustment.'
    ),
    payroll: t(
      '每月只登记一份汇总，已计提的可按原金额、日期关联。仅限模拟总数，不录员工信息。',
      'One monthly total. Match an existing posted accrual by date and amount. No employee details.'
    ),
    pay: t(
      '核对银行回单与实发金额。本页不能发起转账。',
      'Check the bank receipt and net pay. This entry sends no payment.'
    ),
    asset: t(
      '直线法，自购入次月起计提，预计净残值不参与折旧。',
      'Straight-line from the following month, excluding residual value.'
    ),
    receipt: t(
      '按不含税成本登记，同一采购单可分批收货。',
      'Enter cost before tax. Partial receipts can share a purchase order.'
    ),
    sale: t(
      '按不含税售价登记，按仓库和商品移动加权平均结转成本。',
      'Enter sales before tax. Cost uses the moving weighted average per warehouse and SKU.'
    ),
    bill: t('应收账款转应收票据，不计银行到账。', 'Reclassifies customer receivables. No bank receipt.'),
    retire: t(
      '仅限无残料、无处置款的报废，净损失计入营业外支出。',
      'Scrapping with no proceeds or salvage. Net loss goes to non-operating expenses.'
    ),
    discount: t(
      '仅登记已实际到账、无追索权且符合终止确认条件的贴现。',
      'Use only for a settled non-recourse discount that qualifies for derecognition.'
    )
  }
  return (
    <ActionDialog
      title={action[kind]}
      detail={[
        root?.ref,
        hints[kind] ??
          t(
            '先核对业务依据，登记后再单独生成凭证草稿。',
            'Verify the source before registering and generating a separate draft.'
          )
      ]
        .filter(Boolean)
        .join(' · ')}
      cancel={t('取消', 'Cancel')}
      close={() => {
        if (!busy) close()
      }}
      wide
      action={t('确认登记', 'Register')}
      submit={save}
      disabled={!preview?.ok || busy}
    >
      {kind === 'supplement' &&
        (choices.length ? (
          <Choose
            label={t('原凭证', 'Original voucher')}
            value={values.original ?? ''}
            change={(id) => {
              const choice = choices.find((x) => x.voucher.id === id)
              if (choice) {
                setSide(choice.side === 'sale' ? 'sale' : 'purchase')
                update({ original: id, party: choice.party, amount: decimal(choice.available), format: 'manual' })
              }
            }}
            choices={choices.map((x) => [
              x.voucher.id,
              [x.voucher.date, x.voucher.number, x.party, t('可补', 'Available') + ' ' + money(x.available)].join(' · ')
            ])}
            cls="w-full min-w-0 text-sm"
          />
        ) : (
          <p className="text-amber-700">
            {t('暂无可补票的已记账应收、应付凭证', 'No eligible posted receivables or payables.')}
          </p>
        ))}
      {invoice && (
        <div className="rounded-md border p-2 text-xs space-y-2">
          <div className="flex gap-2 flex-wrap items-center">
            <Button
              variant="outline"
              size="sm"
              disabled={kind === 'supplement' && !values.party}
              onClick={() => setExpand(!expand)}
            >
              {t('读取 XML / JSON', 'Read XML / JSON')}
            </Button>
            <span className="text-muted-foreground">
              {values.format && values.format !== 'manual'
                ? values.format.toUpperCase() + ' · ' + t('请复核字段', 'Check fields')
                : t('原文只在本地解析，仅保存登记字段', 'Parsed locally. Only registered fields are saved.')}
            </span>
          </div>
          {expand && (
            <>
              <Label className="grid gap-1">
                {t('选择单张模拟发票', 'Choose a sample invoice')}
                <Input
                  type="file"
                  accept=".xml,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    if (file.size > 262144) {
                      setIssue(t('文件超过 256 KB', 'File exceeds 256 KB'))
                      return
                    }
                    try {
                      importInvoice(await file.text())
                    } catch {
                      setIssue(t('读取失败', 'Read failed'))
                    }
                  }}
                />
              </Label>
              <Textarea
                aria-label={t('发票原文', 'Invoice source')}
                rows={3}
                placeholder={example}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setRaw(example)}>
                  {t('填入示例', 'Fill example')}
                </Button>
                <Button size="sm" onClick={() => importInvoice(raw)} disabled={!raw.trim()}>
                  {t('提取字段', 'Extract fields')}
                </Button>
              </div>
            </>
          )}
          {issue && (
            <p role="alert" className="text-destructive">
              {issue}
            </p>
          )}
        </div>
      )}
      {kind === 'payroll' && (
        <Button
          size="sm"
          variant="outline"
          className="w-fit"
          onClick={() =>
            update({
              people: '3',
              base: '4000',
              bonus: '200',
              leave: '0',
              insurance: '300',
              housing: '200',
              withheld: '25'
            })
          }
        >
          {t('填入模拟汇总', 'Fill example payroll')}
        </Button>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {form.map((f) => (
          <Label className="grid min-w-0 gap-1.5 text-xs" key={f.key}>
            {f.name}
            <Input
              aria-label={f.name}
              type={f.type === 'date' ? 'date' : 'text'}
              inputMode={f.type === 'money' ? 'decimal' : f.type === 'qty' ? 'numeric' : undefined}
              min={f.type === 'date' ? period.id + '-01' : undefined}
              max={f.key === 'date' ? monthEnd(period.id) : undefined}
              maxLength={f.key === 'receipt' ? 15 : 80}
              value={values[f.key] ?? ''}
              placeholder={f.type === 'money' ? '0.00' : undefined}
              onChange={(e) =>
                update({ [f.key]: e.target.value, ...(invoice && f.key !== 'department' ? { format: 'manual' } : {}) })
              }
            />
          </Label>
        ))}
      </div>
      {kind === 'discount' && (
        <Label>
          <Checkbox
            checked={values.confirm === 'yes'}
            onCheckedChange={(v) => update({ confirm: v === true ? 'yes' : 'no' })}
          />
          {t('已核对净到账与无追索权条件', 'Net receipt and non-recourse terms checked')}
        </Label>
      )}
      <div className="rounded-md bg-muted/70 p-3 text-xs leading-5">
        {parsed.success && parsed.data.kind === 'payroll' && (
          <p className="mb-2 font-medium">
            {t('应发 ', 'Gross ') +
              money(payrollBasis(parsed.data).gross) +
              ' · ' +
              t('实发 ', 'Net ') +
              money(payrollBasis(parsed.data).net)}
          </p>
        )}
        {preview?.ok ? (
          preview.row.draft ? (
            <Preview context={p} entries={preview.row.draft.entries} />
          ) : (
            <p>
              {[linked?.number, t('仅关联业务记录，不生成新凭证', 'Reference only. No new posting.')]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )
        ) : (
          <p role="status" className={preview ? 'text-destructive' : 'text-muted-foreground'}>
            {preview?.message ??
              t(
                '填写完整资料后预览。金额最多两位小数，数量填正整数。',
                'Fill required fields for a preview. Use cents and whole quantities.'
              )}
          </p>
        )}
      </div>
    </ActionDialog>
  )
}

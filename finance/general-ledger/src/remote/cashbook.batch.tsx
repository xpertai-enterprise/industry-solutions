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
    summary: t('摘要', 'Summary'),
    category: t('收支类别', 'Category'),
    party: t('往来单位', 'Counterparty'),
    delete: t('批量删除', 'Delete entries')
  }
  const command = batchCommand(rows, field, value, clearParty)
  const affected =
    field === 'delete' ? rows.length : rows.filter((r) => (r[field] ?? '') !== (clearParty ? '' : value.trim())).length
  const deleting = field === 'delete'
  const transfers = rows.some((r) => r.flow === 'transfer')
  const warning = transfers ? t('划转记录将同时影响转入和转出账户。', 'Transfers affect both accounts.') : ''
  const location = [book.company, book.name, account, period.id].join(' · ')
  const count = t('已选 ' + rows.length + ' 笔未关联记录', 'Selected ' + rows.length + ' unlinked entries')
  const net = money(rows.reduce((n, row) => n + row.income - row.expense, 0))
  return (
    <>
      <ActionDialog
        wide
        title={t('批量操作', 'Batch actions')}
        detail={location}
        close={close}
        cancel={t('取消', 'Cancel')}
        disabled={!command}
        action={deleting ? t('删除所选', 'Delete selected') : t('应用修改', 'Apply changes')}
        submit={() => {
          if (!command) return
          if (deleting) ask(true)
          else submit(command)
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <b>{count}</b>
          <span className="tabular-nums">
            {t('收支净额 ', 'Net ')}
            {net}
          </span>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          <div className="fn-label">
            {t('操作项目', 'Action')}
            <Choice
              label={t('操作项目', 'Action')}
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
                {t('新值', 'New value')}
                <Input
                  aria-label={t('新值', 'New value')}
                  maxLength={batchLength[field]}
                  value={value}
                  disabled={clearParty}
                  onChange={(event) => edit(event.target.value)}
                  placeholder={t('填写统一的', 'Enter the new ') + labels[field]}
                />
              </Label>
              {field === 'party' && (
                <>
                  <Label className="text-xs">
                    <Checkbox checked={clearParty} onCheckedChange={(v) => clear(v === true)} />
                    {t('清空往来单位', 'Clear counterparties')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('只改往来单位，辅助核算对象保持原值。', 'Accounting dimensions remain unchanged.')}
                  </p>
                </>
              )}
            </div>
          )}
        </div>
        <p className="break-words rounded-lg bg-muted/60 px-3 py-2 text-[13px] leading-5" role="status">
          {deleting
            ? t('以下 ' + rows.length + ' 笔将被删除。', rows.length + ' entries will be deleted.')
            : command
              ? t(affected + ' 笔的' + labels[field] + '将改为 ', affected + ' changes to ' + labels[field] + ': ') +
                (clearParty ? t('空值', 'empty') : value.trim())
              : clearParty || value.trim()
                ? t('没有可应用的修改。', 'No changes to apply.')
                : t('填写新值后预览修改。', 'Enter the new value to preview changes.')}{' '}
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
          heading={t('确认删除 ' + rows.length + ' 笔日记账？', 'Delete ' + rows.length + ' entries?')}
          approve={t('确认批量删除', 'Confirm deletion')}
          action={() => submit(command)}
        >
          {location} · {t('删除后无法撤销。', 'This cannot be undone.')} {warning}
        </Confirm>
      )}
    </>
  )
}

import { useState } from 'react'
import { Button, Input, Checkbox, Label } from '@xpert-ai/shadcn-ui'
import { money } from '../domain/ledger.js'
import type { Voucher } from '../domain/types.js'
import { normalizeDocument } from '../domain/documents.js'
import { numberRule, officialNumber } from '../domain/documents-number.js'
import type { FinanceProps } from './view-types'
import { tr } from './shared'
import { ActionDialog, Choice, Preview, total } from './vouchers.ui'
import { voucherText } from './vouchers.locale'
import { voucherLabel } from './vouchers.model'
import { PrintDialog } from './vouchers.print'

type Props = { p: FinanceProps; voucher: Voucher; disabled: boolean }
export function FileLinks({ p, voucher, disabled }: Props) {
  const t = tr(p.locale)
  if (p.book.team?.as && !p.book.documents) return null
  const count = p.book.documents?.allocations.filter((a) => a.voucher === voucher.id && !a.released).length ?? 0
  return (
    <>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => p.go('documents', voucher.id)}>
        {t('凭证原件', 'Documents')} ({count})
      </Button>
      {!p.book.team?.as && voucher.bankOrigins && (
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => p.go('documents', 'bank')}>
          {t('流水回执', 'Bank receipt')} ({voucher.bankOrigins.length})
        </Button>
      )}
    </>
  )
}
export function SaveTemplate({ p, voucher: v, disabled }: Props) {
  const t = tr(p.locale)
  const [open, toggle] = useState(false)
  const [name, set] = useState('')
  if (p.book.team?.as) return null
  const prior = [...(p.book.documents?.templates ?? [])]
    .reverse()
    .find((t) => normalizeDocument(name) === normalizeDocument(t.name))
  const close = () => toggle(false)
  const submit = async () => {
    if (
      await p.run({
        type: 'documents',
        op: { type: 'template', voucher: v.id, revision: v.revision, name: name.trim(), prior: prior?.id }
      })
    )
      close()
  }
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        title={t('请先保存可通过校验的分录。', 'Save valid entries before creating a template.')}
        onClick={() => {
          set(v.summary.slice(0, 60))
          toggle(true)
        }}
      >
        {t('另存为模板', 'Save template')}
      </Button>
      {open && (
        <ActionDialog
          title={t('保存凭证模板', 'Save voucher template')}
          detail={t(
            '仅保存摘要和分录。套用时默认只填科目与现金流，需重新填写原件依据。',
            'Only the summary and lines are stored. Templates default to account layouts and require fresh evidence.'
          )}
          cancel={t('取消', 'Cancel')}
          close={close}
          disabled={!name.trim()}
          action={prior ? t('保存新版本', 'Save new version') : t('保存模板', 'Save template')}
          submit={submit}
        >
          <Label className="fn-label">
            {t('模板名称', 'Template name')}
            <Input value={name} maxLength={60} onChange={(e) => set(e.target.value)} />
          </Label>
          {prior && (
            <p className="text-xs text-muted-foreground">
              {t('原版本保留，将创建 ', 'Prior versions retained. New version ')}v{prior.version + 1}
            </p>
          )}
          <Preview context={p} entries={v.entries} />
        </ActionDialog>
      )}
    </>
  )
}
function NumberSettings({ p, close }: { p: FinanceProps; close: () => void }) {
  const { book, period, locale } = p,
    t = tr(locale)
  const rule = numberRule(book, period)
  const [prefix, change] = useState(rule.prefix),
    [first, setFirst] = useState(String(rule.first)),
    [width, setWidth] = useState(String(rule.width))
  const blocked =
    period.status !== 'open' ||
    period.vouchers.some((v) => v.kind === 'closing' || !['draft', 'returned'].includes(v.status))
  const valid =
    /^[\u3400-\u9fffA-Za-z]{1,4}$/.test(prefix.trim()) && /^[1-9]\d{0,7}$/.test(first) && first.length <= Number(width)
  const numbering = { prefix: prefix.trim(), first: Number(first), width: Number(width) }
  return (
    <ActionDialog
      title={t('凭证字与编号', 'Voucher numbering')}
      detail={
        book.name +
        ' · ' +
        period.id +
        ' · ' +
        t(
          '过账时按本期流水号分配。已有送审或已记账凭证后不能更改。',
          'Numbers are assigned on posting. Locked after submission or posting.'
        )
      }
      close={close}
      cancel={t('关闭', 'Close')}
      action={blocked ? undefined : t('保存编号规则', 'Save numbering rule')}
      disabled={!valid}
      submit={async () => {
        if (!blocked && valid && (await p.run({ type: 'documents', op: { type: 'numbering', ...numbering } }))) close()
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Label className="fn-label">
          {t('凭证字', 'Prefix')}
          <Input value={prefix} disabled={blocked} maxLength={4} onChange={(e) => change(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t('起始号', 'First number')}
          <Input
            value={first}
            inputMode="numeric"
            disabled={blocked}
            maxLength={8}
            onChange={(e) => setFirst(e.target.value)}
          />
        </Label>
        <div className="fn-label">
          {t('最少位数', 'Minimum digits')}
          {blocked ? (
            width
          ) : (
            <Choice
              label={t('最少位数', 'Minimum digits')}
              value={width}
              options={['3', '4', '5', '6', '7', '8'].map((n) => [n, n])}
              change={setWidth}
            />
          )}
        </div>
        <div className="fn-label">
          {t('本期首号', 'First voucher')}
          <span className="text-base tabular-nums">
            {valid ? officialNumber({ ...numbering, period: period.id }, Number(first)) : '—'}
          </span>
        </div>
      </div>
      {!valid && (
        <p className="text-xs text-destructive">
          {t(
            '凭证字限 1–4 个汉字或字母，起始号应为正整数且不超过所选位数。',
            'Use 1–4 letters or Chinese characters and a positive start within the chosen width.'
          )}
        </p>
      )}
    </ActionDialog>
  )
}

function History({ p, close }: { p: FinanceProps; close: () => void }) {
  const { locale, book } = p,
    t = tr(locale),
    labels = voucherText[locale]
  const [query, search] = useState(''),
    [status, select] = useState('all'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [selected, mark] = useState<string[]>([]),
    [printing, print] = useState(false)
  const needle = normalizeDocument(query)
  const rows = book.periods
    .filter((p) => p.status !== 'future')
    .flatMap((period) => period.vouchers.map((voucher) => ({ period, voucher })))
    .filter(
      ({ period, voucher: v }) =>
        (!from || v.date >= from) &&
        (!to || v.date <= to) &&
        (status === 'all' || v.status === status) &&
        (!needle ||
          [
            period.id,
            voucherLabel(v, period.id, labels),
            v.summary,
            v.evidence,
            v.note,
            v.source,
            v.author,
            v.reviewer,
            ...v.entries.flatMap((e) => [e.code, e.aux, e.memo, book.accounts.find((a) => a.code === e.code)?.name])
          ].some((s) => s && normalizeDocument(s).includes(needle)))
    )
    .sort((a, b) => a.voucher.date.localeCompare(b.voucher.date))
  const chosen = rows.filter((r) => selected.includes(r.voucher.id))
  const reset = () => mark([])
  if (printing && chosen.length && p.canExport !== false) {
    const { period, voucher } = chosen[0]
    return (
      <PrintDialog
        batch={chosen}
        context={{ ...p, period }}
        voucher={voucher}
        unsaved={false}
        draft={voucher}
        close={() => print(false)}
      />
    )
  }
  return (
    <ActionDialog
      title={t('跨期检索与打印', 'Search and print across periods')}
      detail={
        book.company +
        ' · ' +
        book.name +
        ' · ' +
        t(
          '勾选需要打印的凭证，每张单独起页，保留当前审签状态。',
          'Each selected voucher starts a new page and retains its current approval status.'
        )
      }
      close={close}
      cancel={t('关闭', 'Close')}
      wide
      disabled={!chosen.length || p.canExport === false}
      action={t('批量打印', 'Print selected') + ' (' + chosen.length + ')'}
      submit={async () => {
        if (p.canExport !== false && (!p.authorizeExport || (await p.authorizeExport()))) print(true)
      }}
    >
      <Input
        value={query}
        placeholder={t('凭证号、摘要、科目、辅助对象', 'Number, summary, account or dimension')}
        aria-label={t('跨期搜索', 'Search all periods')}
        onChange={(e) => {
          search(e.target.value)
          reset()
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Input
          type="date"
          className="min-w-36 flex-1"
          aria-label={t('起始日期', 'From date')}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            reset()
          }}
        />
        <Input
          type="date"
          className="min-w-36 flex-1"
          aria-label={t('截止日期', 'Through date')}
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            reset()
          }}
        />
        <Choice
          label={t('跨期凭证状态', 'Voucher status')}
          value={status}
          change={(s) => {
            select(s)
            reset()
          }}
          options={[
            ['all', t('全部状态', 'All statuses')],
            ['draft', labels.draft],
            ['returned', labels.returned],
            ['pending', labels.pending],
            ['approved', labels.approved],
            ['posted', labels.posted]
          ]}
        />
      </div>
      <Label className="text-xs">
        <Checkbox
          checked={!!rows.length && chosen.length === rows.length ? true : chosen.length ? 'indeterminate' : false}
          disabled={!rows.length}
          onCheckedChange={(v) => mark(v ? rows.map((r) => r.voucher.id) : [])}
        />
        {t('全选检索结果', 'Select all results')} · {rows.length}
      </Label>
      <div className="max-h-[44vh] divide-y overflow-auto border-y">
        {!rows.length && (
          <p className="py-4 text-sm text-muted-foreground">
            {from && to && from > to
              ? t('日期范围无效', 'Invalid date range')
              : t('未找到凭证', 'No matching vouchers')}
          </p>
        )}
        {rows.map(({ period, voucher: v }) => (
          <div key={v.id} className="flex min-w-0 items-center gap-3 py-2">
            <Checkbox
              aria-label={v.date + ' · ' + voucherLabel(v, period.id, labels)}
              checked={selected.includes(v.id)}
              onCheckedChange={(flag) => mark(flag ? [...selected, v.id] : selected.filter((id) => id !== v.id))}
            />
            <div className="min-w-0 flex-1">
              <Button
                size="xs"
                variant="link"
                className="h-auto p-0"
                onClick={() => {
                  close()
                  p.go('journal', v.id)
                }}
              >
                {v.date} · {voucherLabel(v, period.id, labels)}
              </Button>
              <p className="truncate text-[13px]">{v.summary}</p>
            </div>
            <div className="text-right text-xs tabular-nums">
              {money(total(v.entries))}
              <p className="text-muted-foreground">{labels[v.status]}</p>
            </div>
          </div>
        ))}
      </div>
    </ActionDialog>
  )
}

export function JournalLibrary({ p }: { p: FinanceProps }) {
  const t = tr(p.locale)
  const [dialog, set] = useState<'history' | 'numbering'>()
  const close = () => set(undefined)
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => set('history')}>
        {t('跨期检索', 'All periods')}
      </Button>
      {!p.book.team?.as && (
        <>
          <Button variant="outline" size="sm" onClick={() => set('numbering')}>
            {t('编号规则', 'Numbering')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => p.go('documents', 'bank')}>
            {t('流水制证', 'Bank drafts')}
          </Button>
        </>
      )}
      {dialog === 'history' && <History p={p} close={close} />}
      {dialog === 'numbering' && !p.book.team?.as && <NumberSettings p={p} close={close} />}
    </>
  )
}

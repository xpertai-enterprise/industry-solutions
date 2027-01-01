import { remoteText } from './remote.locale'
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
        {t(...remoteText.vouchers.library.documents)} ({count})
      </Button>
      {!p.book.team?.as && voucher.bankOrigins && (
        <Button variant="outline" size="sm" disabled={disabled} onClick={() => p.go('documents', 'bank')}>
          {t(...remoteText.vouchers.library.bankReceipt)} ({voucher.bankOrigins.length})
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
        title={t(...remoteText.vouchers.library.saveValidEntriesBeforeCreatingATemplate)}
        onClick={() => {
          set(v.summary.slice(0, 60))
          toggle(true)
        }}
      >
        {t(...remoteText.vouchers.library.saveAsTemplate)}
      </Button>
      {open && (
        <ActionDialog
          title={t(...remoteText.vouchers.library.saveVoucherTemplate)}
          detail={t(
            ...remoteText.vouchers.library.onlyTheSummaryAndLinesAreStoredTemplatesDefaultToAccountLayoutsAndRequireFreshEvidence
          )}
          cancel={t(...remoteText.app.cancel)}
          close={close}
          disabled={!name.trim()}
          action={prior ? t(...remoteText.vouchers.library.saveNewVersion) : t(...remoteText.vouchers.library.saveTemplate)}
          submit={submit}
        >
          <Label className="fn-label">
            {t(...remoteText.vouchers.library.templateName)}
            <Input value={name} maxLength={60} onChange={(e) => set(e.target.value)} />
          </Label>
          {prior && (
            <p className="text-xs text-muted-foreground">
              {t(...remoteText.vouchers.library.priorVersionsRetainedNewVersion)}v{prior.version + 1}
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
      title={t(...remoteText.vouchers.library.voucherNumbering)}
      detail={
        book.name +
        ' · ' +
        period.id +
        ' · ' +
        t(
          ...remoteText.vouchers.library.numbersAreAssignedOnPostingLockedAfterSubmissionOrPosting
        )
      }
      close={close}
      cancel={t(...remoteText.vouchers.library.close)}
      action={blocked ? undefined : t(...remoteText.vouchers.library.saveNumberingRule)}
      disabled={!valid}
      submit={async () => {
        if (!blocked && valid && (await p.run({ type: 'documents', op: { type: 'numbering', ...numbering } }))) close()
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Label className="fn-label">
          {t(...remoteText.vouchers.library.prefix)}
          <Input value={prefix} disabled={blocked} maxLength={4} onChange={(e) => change(e.target.value)} />
        </Label>
        <Label className="fn-label">
          {t(...remoteText.vouchers.library.firstNumber)}
          <Input
            value={first}
            inputMode="numeric"
            disabled={blocked}
            maxLength={8}
            onChange={(e) => setFirst(e.target.value)}
          />
        </Label>
        <div className="fn-label">
          {t(...remoteText.vouchers.library.minimumDigits)}
          {blocked ? (
            width
          ) : (
            <Choice
              label={t(...remoteText.vouchers.library.minimumDigits)}
              value={width}
              options={['3', '4', '5', '6', '7', '8'].map((n) => [n, n])}
              change={setWidth}
            />
          )}
        </div>
        <div className="fn-label">
          {t(...remoteText.vouchers.library.firstVoucher)}
          <span className="text-base tabular-nums">
            {valid ? officialNumber({ ...numbering, period: period.id }, Number(first)) : '—'}
          </span>
        </div>
      </div>
      {!valid && (
        <p className="text-xs text-destructive">
          {t(
            ...remoteText.vouchers.library.use14LettersOrChineseCharactersAndAPositiveStartWithinTheChosenWidth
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
      title={t(...remoteText.vouchers.library.searchAndPrintAcrossPeriods)}
      detail={
        book.company +
        ' · ' +
        book.name +
        ' · ' +
        t(
          ...remoteText.vouchers.library.eachSelectedVoucherStartsANewPageAndRetainsItsCurrentApprovalStatus
        )
      }
      close={close}
      cancel={t(...remoteText.vouchers.library.close)}
      wide
      disabled={!chosen.length || p.canExport === false}
      action={t(...remoteText.vouchers.library.printSelected) + ' (' + chosen.length + ')'}
      submit={async () => {
        if (p.canExport !== false && (!p.authorizeExport || (await p.authorizeExport()))) print(true)
      }}
    >
      <Input
        value={query}
        placeholder={t(...remoteText.vouchers.library.numberSummaryAccountOrDimension)}
        aria-label={t(...remoteText.vouchers.library.searchAllPeriods)}
        onChange={(e) => {
          search(e.target.value)
          reset()
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Input
          type="date"
          className="min-w-36 flex-1"
          aria-label={t(...remoteText.vouchers.library.fromDate)}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value)
            reset()
          }}
        />
        <Input
          type="date"
          className="min-w-36 flex-1"
          aria-label={t(...remoteText.vouchers.library.throughDate)}
          value={to}
          onChange={(e) => {
            setTo(e.target.value)
            reset()
          }}
        />
        <Choice
          label={t(...remoteText.vouchers.library.voucherStatus)}
          value={status}
          change={(s) => {
            select(s)
            reset()
          }}
          options={[
            ['all', t(...remoteText.cashbook.allStatuses)],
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
        {t(...remoteText.vouchers.library.selectAllResults)} · {rows.length}
      </Label>
      <div className="max-h-[44vh] divide-y overflow-auto border-y">
        {!rows.length && (
          <p className="py-4 text-sm text-muted-foreground">
            {from && to && from > to
              ? t(...remoteText.vouchers.library.invalidDateRange)
              : t(...remoteText.vouchers.library.noMatchingVouchers)}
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
        {t(...remoteText.vouchers.library.allPeriods)}
      </Button>
      {!p.book.team?.as && (
        <>
          <Button variant="outline" size="sm" onClick={() => set('numbering')}>
            {t(...remoteText.vouchers.library.numbering)}
          </Button>
          <Button variant="outline" size="sm" onClick={() => p.go('documents', 'bank')}>
            {t(...remoteText.banking.bankDrafts)}
          </Button>
        </>
      )}
      {dialog === 'history' && <History p={p} close={close} />}
      {dialog === 'numbering' && !p.book.team?.as && <NumberSettings p={p} close={close} />}
    </>
  )
}

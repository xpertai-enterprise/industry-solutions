import { useRef } from 'react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import { Download01Icon, PrinterIcon } from '@hugeicons/core-free-icons'
import type { Draft, Voucher } from '../domain/types'
import { flowNames, money } from '../domain/ledger'
import { people } from '../simulation/actions.js'
import { voucherText } from './vouchers.locale'
import { uppercaseCny, voucherLabel } from './vouchers.model'
import { total } from './vouchers.ui'
import type { FinanceProps } from './view-types'
import { numberRule } from '../domain/documents-number'

// The file is a self-contained print copy of the same React-rendered text, with no scripts or external resources.
const paperStyle = `
.fn-voucher-paper{background:white;color:#172521;padding:1.1rem;overflow-wrap:anywhere;white-space:normal;font:12px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums}
.fn-voucher-paper h2{font-size:20px;font-weight:600;text-align:center;letter-spacing:.08em;margin:0 0 12px}
.fn-voucher-paper header,.fn-voucher-paper footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:5px 16px;margin:8px 0}
.fn-voucher-paper table{width:100%;border-collapse:collapse;table-layout:fixed;font:inherit;margin:10px 0}
.fn-voucher-paper th,.fn-voucher-paper td{border:1px solid #5a6965;padding:6px 5px;vertical-align:middle}
.fn-voucher-paper th{font-weight:600;text-align:center}
.fn-voucher-paper td:nth-last-child(-n+2){text-align:right}
.fn-voucher-paper tr,.fn-voucher-paper footer,.fn-voucher-paper header{break-inside:avoid}
.fn-voucher-paper p{margin:5px 0;white-space:pre-wrap}
.fn-voucher-paper+.fn-voucher-paper{break-before:page}
@media print{.fn-voucher-paper{padding:0;color:#000;font-size:10pt}.fn-voucher-paper thead{display:table-header-group}}
`

type PrintDetails = { context: FinanceProps; draft: Draft; voucher?: Voucher; unsaved: boolean }

export function VoucherPaper({ context, draft, voucher: v, unsaved }: PrintDetails) {
  const { book, locale } = context
  const t = voucherText[locale]
  const debit = total(draft.entries)
  const credit = total(draft.entries, 'credit')
  const status = !v || unsaved ? t.unsaved : v.status === 'draft' ? voucherLabel(v, context.period.id, t) : t[v.status]
  return (
    <article className="fn-voucher-paper" lang={locale}>
      <h2>{t.voucher}</h2>
      <header>
        <strong>
          {book.company} · {book.name}
        </strong>
        <span>
          {t.practice} · {status}
          {v && !v.number && !unsaved && v.status !== 'draft' && ' · ' + voucherLabel(v, context.period.id, t)}
        </span>
      </header>
      <header>
        <span>
          {t.date}　{draft.date || '—'}
        </span>
        <span>
          {t.no}　{v?.number ?? numberRule(book, context.period).prefix + ' · ' + t.unnumbered}
        </span>
        <span>
          {t.attachments}　{draft.attachmentCount ?? '—'}
        </span>
      </header>
      <p>
        {t.memo}　{draft.summary || '—'}
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead style={{ width: '7%' }}>{t.sequence}</TableHead>
            <TableHead style={{ width: '22%' }}>{t.entryNote}</TableHead>
            <TableHead>
              {t.account} / {t.aux}
            </TableHead>
            <TableHead style={{ width: '18%' }}>{t.debit}</TableHead>
            <TableHead style={{ width: '18%' }}>{t.credit}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {draft.entries.map((line, index) => (
            <TableRow key={index}>
              <TableCell>{index + 1}</TableCell>
              <TableCell>{line.memo || draft.summary}</TableCell>
              <TableCell>
                {[
                  line.code,
                  book.accounts.find((a) => a.code === line.code)?.name,
                  line.aux,
                  line.flow && flowNames[line.flow][locale === 'zh-CN' ? 0 : 1]
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </TableCell>
              <TableCell>{line.debit ? money(line.debit) : ''}</TableCell>
              <TableCell>{line.credit ? money(line.credit) : ''}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell colSpan={3}>
              {t.total}　{debit === credit ? uppercaseCny(debit) : t.unbalanced}
            </TableCell>
            <TableCell>{money(debit)}</TableCell>
            <TableCell>{money(credit)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <p>
        {t.evidence}　{draft.evidence || '—'}
      </p>
      {!!draft.note && (
        <p>
          {t.note}　{draft.note}
        </p>
      )}
      <footer>
        <span>
          {t.author}　{v?.author ?? (book.team ? '—' : people.prepare)}
        </span>
        <span>
          {t.reviewer}　{v?.reviewer ?? '—'}
        </span>
        <span>
          {t.postedBy}　{v?.postedBy ?? '—'}
        </span>
      </footer>
    </article>
  )
}

export type PrintRow = { period: FinanceProps['period']; voucher: Voucher }
export function PrintDialog({ close, batch, ...details }: PrintDetails & { close: () => void; batch?: PrintRow[] }) {
  const t = voucherText[details.context.locale]
  const paper = useRef<HTMLDivElement>(null)
  const permit = async () =>
    details.context.canExport !== false &&
    (!details.context.authorizeExport || (await details.context.authorizeExport()))
  const download = async () => {
    if (!(await permit())) return
    const content = paper.current?.querySelectorAll('article')
    if (!content) return
    const html =
      '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>' +
      t.voucher +
      '</title><style>' +
      paperStyle +
      '</style>' +
      [...content].map((item) => item.outerHTML).join('')
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
    const anchor = document.createElement('a')
    const label = details.voucher ? voucherLabel(details.voucher, details.context.period.id, t) : t.unsaved
    anchor.download =
      [
        t.voucher,
        batch ? batch[0].period.id : details.context.period.id,
        batch ? batch.at(-1)!.period.id + '-' + batch.length : label
      ].join('-') + '.html'
    anchor.href = url
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent showCloseButton={false} className="max-h-[92dvh] overflow-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t.printDialog}</DialogTitle>
          <DialogDescription>{t.printHint}</DialogDescription>
        </DialogHeader>
        <style>{paperStyle}</style>
        <div ref={paper} className="min-w-0 overflow-auto border print:overflow-visible print:border-0">
          <div className="min-w-[540px] print:min-w-0">
            {batch ? (
              batch.map(({ period, voucher }) => (
                <VoucherPaper
                  key={voucher.id}
                  context={{ ...details.context, period }}
                  voucher={voucher}
                  draft={voucher}
                  unsaved={false}
                />
              ))
            ) : (
              <VoucherPaper {...details} />
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            {t.close}
          </Button>
          <Button variant="outline" disabled={details.context.canExport === false} onClick={download}>
            <Icon icon={Download01Icon} />
            {t.printFile}
          </Button>
          <Button
            disabled={details.context.canExport === false}
            onClick={async () => {
              if (await permit()) window.print()
            }}
          >
            <Icon icon={PrinterIcon} />
            {t.printNow}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

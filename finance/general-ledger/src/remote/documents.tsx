import { remoteText } from './remote.locale'
import { useMemo, useRef, useState } from 'react'
import {
  Badge,
  Button,
  Checkbox,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
  Input,
  Label,
  Textarea,
  cn
} from '@xpert-ai/shadcn-ui'
import { Download01Icon, FileAddIcon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  allocated,
  allocationLimit,
  BOOK_LIMIT,
  FILE_LIMIT,
  emptyDocuments,
  inspectDocument,
  invoiceReservation,
  sameDocument,
  latestFile,
  normalizeDocument,
  similarFiles,
  type DocumentKind,
  type DocumentsCommand,
  type Original
} from '../domain/documents.js'
import { money, parseAmount, decimal } from '../domain/ledger.js'
import type { Locale } from '../domain/types.js'
import { BankDrafts } from './documents.bank'
import { Choose, Confirm, tr } from './shared'
import { ActionDialog, Choice } from './vouchers.ui'
import { voucherLabel } from './vouchers.model'
import { voucherText } from './vouchers.locale'
import type { FinanceProps } from './view-types'

const kinds = (locale: Locale): Record<DocumentKind, string> => {
  const t = tr(locale)
  return {
    receipt: t(...remoteText.documents.bankReceipt),
    invoice: t(...remoteText.documents.invoice),
    contract: t(...remoteText.documents.contract),
    acceptance: t(...remoteText.documents.acceptance),
    other: t(...remoteText.documents.other)
  }
}
const kindKeys: DocumentKind[] = ['receipt', 'invoice', 'contract', 'acceptance', 'other']
function Status({ file, locale }: { file: Original; locale: Locale }) {
  const t = tr(locale)
  return (
    <Badge variant={!file.review ? 'secondary' : file.review.approved ? 'success' : 'warning'}>
      {!file.review
        ? t(...remoteText.documents.pendingReview)
        : file.review.approved
          ? t(...remoteText.briefing.recovery.verified)
          : t(...remoteText.documents.replacementNeeded)}
    </Badge>
  )
}
type Op = DocumentsCommand['op']
function Upload({
  p,
  prior,
  close,
  complete,
  revise
}: {
  p: FinanceProps
  prior?: Original
  close: () => void
  complete: (id: string) => void
  revise: (file: Original) => void
}) {
  const { book, period, locale } = p,
    t = tr(locale)
  const state = book.documents ?? emptyDocuments()
  const [business, setBusiness] = useState(prior?.business ?? '')
  const [kind, change] = useState<DocumentKind>(prior?.kind ?? 'receipt')
  const [amount, setAmount] = useState(prior?.amount ? decimal(prior.amount) : '')
  const [file, setFile] = useState<{ fileName: string; data: string; digest: string; size: number }>()
  const [error, show] = useState('')
  const [busy, setBusy] = useState(false)
  const token = useRef(0)
  const previous = latestFile(state, business, kind)
  const duplicate = file && state.files.find((f) => f.digest === file.digest)
  const fen = parseAmount(amount)
  const possible = business.trim() ? similarFiles(state, { business, kind, amount: fen ?? 0 }) : []
  const problem =
    error ||
    (duplicate
      ? t(...remoteText.documents.alreadyStoredAs) + duplicate.period + ' · ' + duplicate.id
      : previous && !prior
        ? t(
            ...remoteText.documents.referenceAlreadyExistsChooseThatFileAndAddAVersion
          )
        : fen === null
          ? t(...remoteText.documents.enterAValidAmount)
          : file && state.files.reduce((a, f) => a + f.size, file.size) > BOOK_LIMIT
            ? t(...remoteText.documents.thisBookWouldExceed1Mib)
            : business.trim().length > 100
              ? t(...remoteText.documents.referenceTooLong)
              : '')
  const blocked = busy || !!problem || !file || !business.trim() || fen === null
  const load = async (f?: File) => {
    const rev = ++token.current
    setFile(undefined)
    show('')
    setBusy(false)
    if (!f) return
    if (f.size > FILE_LIMIT || !f.size)
      return show(t(...remoteText.documents.chooseANonemptyFileUpTo60Kib))
    setBusy(true)
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      if (token.current !== rev) return
      let raw = ''
      for (const n of bytes) raw += String.fromCharCode(n)
      const data = btoa(raw)
      const meta = inspectDocument(f.name, data)
      if (!meta || f.name.length > 120)
        return show(t(...remoteText.documents.checkTheNameActualFormatOrUtf8Encoding))
      setFile({ fileName: f.name, data, ...meta })
    } catch {
      if (token.current === rev) show(t(...remoteText.documents.couldNotReadTheFile))
    } finally {
      if (token.current === rev) setBusy(false)
    }
  }
  const submit = async () => {
    if (blocked || !file || fen === null) return
    const ok = await p.run({
      type: 'documents',
      op: {
        type: 'upload',
        fileName: file.fileName,
        data: file.data,
        kind,
        business: business.trim(),
        amount: fen,
        prior: prior?.id
      }
    })
    if (ok) complete('DOC-' + (state.files.length + 1))
  }
  return (
    <ActionDialog
      title={prior ? t(...remoteText.documents.addDocumentVersion) : t(...remoteText.documents.uploadDocument)}
      cancel={t(...remoteText.app.cancel)}
      close={close}
      action={t(...remoteText.documents.uploadFile)}
      disabled={blocked}
      submit={submit}
      detail={[
        book.company,
        book.name,
        period.id,
        t(...remoteText.documents.usePracticeDataOnlyUploadingDoesNotCreateVouchers)
      ].join(' · ')}
    >
      <div className="grid min-w-0 gap-3">
        <Label className="fn-label">
          {t(...remoteText.documents.chooseFile)}
          <Input
            type="file"
            accept=".txt,.xml,.csv,.png,.jpg,.jpeg,.pdf"
            onChange={(e) => void load(e.target.files?.[0])}
          />
        </Label>
        <p className="text-xs leading-5 text-muted-foreground">
          {t(
            ...remoteText.documents.upTo60KibPerFilePdfPngJpegOrUtf8TxtXmlAndCsv
          )}
        </p>
        {possible.length > 0 && (
          <p className="bn-warning">
            {t(...remoteText.documents.possibleDuplicatesCheckBeforeCreatingAnotherRecord)}{' '}
            · {possible.map((f) => f.business + ' (' + f.period + ')').join(' · ')}
          </p>
        )}
        {file && <div className="break-all rounded-lg bg-muted p-2 font-mono text-xs">SHA-256 · {file.digest}</div>}
        <Label className="fn-label">
          {t(...remoteText.documents.businessReference)}
          <Input disabled={!!prior} maxLength={100} value={business} onChange={(e) => setBusiness(e.target.value)} />
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <div className="fn-label">
            {t(...remoteText.documents.documentType)}
            <Choose
              cls="w-full"
              disabled={!!prior}
              label={t(...remoteText.documents.documentType)}
              value={kind}
              choices={Object.entries(kinds(locale))}
              change={(s) => {
                const key = kindKeys.find((k) => k === s)
                if (key) change(key)
              }}
            />
          </div>
          <Label className="fn-label">
            {t(...remoteText.documents.amountCny)}
            <Input
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              disabled={!!prior}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Label>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          {prior
            ? t(
                ...remoteText.documents.priorVersionsAndAllocationsStayOnFileVerifyEachNewVersion
              )
            : t(
                ...remoteText.documents.leaveBlankForSupportingDocumentsWithoutAMonetaryAllocation
              )}
        </p>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        {previous && !prior && !duplicate && (
          <Button size="sm" variant="outline" onClick={() => revise(previous)}>
            {previous.period} · {previous.id} · {t(...remoteText.documents.addVersionAndReselectFile)}
          </Button>
        )}
      </div>
    </ActionDialog>
  )
}
function Details({
  p,
  file,
  writable,
  onVersion
}: {
  p: FinanceProps
  file: Original
  writable: boolean
  onVersion: () => void
}) {
  const { locale, period, book } = p,
    t = tr(locale),
    state = book.documents ?? emptyDocuments()
  const [mode, open] = useState<string>()
  const possible = similarFiles(state, file)
  const [confirmed, ack] = useState<string[]>([])
  const [approved, status] = useState('ok')
  const [reason, note] = useState('')
  const [amount, edit] = useState('')
  const [target, pick] = useState('')
  const latest = latestFile(state, file.business, file.kind) === file
  const scans = new Map(state.files.filter((f) => sameDocument(f, file.business, file.kind)).map((f) => [f.id, f]))
  const used = state.allocations.filter((a) => scans.has(a.file))
  const remaining = file.amount - allocated(state, file.business, undefined, file.kind)
  const invoice = invoiceReservation(book, file)
  const checked = useMemo(() => inspectDocument(file.fileName, file.data)?.digest === file.digest, [file])
  const choices = period.vouchers.filter(
    (v) =>
      v.kind !== 'closing' &&
      (!invoice || (invoice.voucherId === v.id && invoice.amount === file.amount)) &&
      !used.some((a) => a.file === file.id && a.voucher === v.id && !a.released)
  )
  const selected = choices.find((v) => v.id === target)
  const close = () => open(undefined)
  async function run(op: Op) {
    if (await p.run({ type: 'documents', op })) {
      close()
      return true
    }
    return false
  }
  const download = async () => {
    if (
      p.canExport === false ||
      !checked ||
      (p.authorizeExport && !(await p.authorizeExport())) ||
      !(await run({ type: 'download', file: file.id }))
    )
      return
    try {
      const body = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0))
      const url = URL.createObjectURL(new Blob([body], { type: 'application/octet-stream' }))
      const link = document.createElement('a')
      link.href = url
      link.download = file.fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch {
      p.notify(t(...remoteText.documents.downloadRequestLoggedCheckBrowserPermissions))
    }
  }
  const allowance = selected ? allocationLimit(state, file, selected) : 0
  const fen = parseAmount(amount)
  const canAssign = !!selected && fen !== null && fen <= allowance && (file.amount === 0 || !!fen)
  return (
    <section className="min-w-0 space-y-4 rounded-lg border p-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="break-all text-base">{file.business}</strong>
        <span>v{file.version}</span>
        <Status file={file} locale={locale} />
      </div>
      <div className="break-all rounded-lg bg-muted/60 p-3 leading-5">
        <p>
          {file.fileName} · {file.size} B
        </p>
        <p className="text-xs text-muted-foreground">
          {file.actor} · {file.period} · {file.id}
        </p>
        <p className="mt-2 font-mono text-xs">SHA-256 · {file.digest}</p>
        <p className={cn('mt-1 text-xs', checked ? 'text-primary' : 'text-destructive')}>
          {checked
            ? t(...remoteText.documents.digestVerified)
            : t(...remoteText.documents.fileUnavailableOrDigestMismatch)}
        </p>
      </div>
      {checked && (
        <Collapsible className="rounded-lg border p-3 text-sm">
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" className="h-auto w-full justify-start rounded-none p-0 text-left">
              {t(...remoteText.documents.previewOriginal)}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
          {/\.(png|jpe?g)$/i.test(file.fileName) ? (
            <img
              className="max-h-80 max-w-full object-contain"
              src={'data:image/' + (/\.png$/i.test(file.fileName) ? 'png' : 'jpeg') + ';base64,' + file.data}
              alt={file.fileName}
            />
          ) : /\.pdf$/i.test(file.fileName) ? (
            <p>
              {t(...remoteText.documents.pdfMetadataOnlyDownloadRequiresExportAccess)}
            </p>
          ) : (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all">
              {new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)))}
            </pre>
          )}
          </CollapsibleContent>
        </Collapsible>
      )}
      {!file.review && possible.length > 0 && (
        <p className="bn-warning">
          {t(...remoteText.documents.reviewPotentialDuplicatesByTypeAmountAndReference)} ·{' '}
          {possible.map((f) => f.business + ' / ' + f.id).join(' · ')}
        </p>
      )}
      {file.review?.checkedAgainst && (
        <p className="text-xs">
          {t(...remoteText.documents.confirmedDistinctFrom)} · {file.review.checkedAgainst.join(' · ')}
        </p>
      )}
      {file.review && (
        <p className="break-words">
          {file.review.actor} · {file.review.reason}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {writable && !file.review && (
          <Button size="sm" disabled={!checked} onClick={() => open('review')}>
            {t(...remoteText.documents.reviewFile)}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={!checked || p.canExport === false}
          onClick={() => open('download')}
        >
          <Icon icon={Download01Icon} />
          {t(...remoteText.documents.download)}
        </Button>
        {writable && latest && (
          <Button variant="outline" size="sm" onClick={onVersion}>
            {t(...remoteText.documents.addVersion)}
          </Button>
        )}
      </div>
      <div className="space-y-2 border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>{t(...remoteText.documents.voucherLinks)}</b>
          {writable && latest && file.review?.approved && (remaining > 0 || !file.amount) && (
            <Button
              size="sm"
              disabled={!!invoice && !choices.length}
              onClick={() => {
                open('assign')
                pick('')
                edit('')
              }}
            >
              {t(...remoteText.documents.allocateVoucher)}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {file.amount
            ? [
                t(...remoteText.documents.document) + money(file.amount),
                t(...remoteText.documents.availableAcrossVersions) + money(remaining)
              ].join(' · ')
            : t(...remoteText.documents.supportingFileOnly)}
        </p>
        {invoice && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {t(...remoteText.documents.subledgerVoucher)}
            <Button variant="link" className="h-auto p-0" onClick={() => p.go('journal', invoice.voucherId)}>
              {invoice.voucherId}
            </Button>
            <span>
              {invoice.amount !== file.amount
                ? t(...remoteText.documents.invoiceTotalDiffersFromTheSubledgerCheckTheOriginal)
                : t(...remoteText.documents.allScansOfThisInvoiceAreReservedForThisVoucher)}
            </span>
          </div>
        )}
        {!invoice && !used.length && (
          <p className="text-xs text-muted-foreground">{t(...remoteText.documents.noLinksForThisDocument)}</p>
        )}
        {used.map((a, i) => {
          const scan = scans.get(a.file)
          const sourcePeriod = book.periods.find((per) => per.id === scan?.period)
          const v = sourcePeriod?.vouchers.find((v) => v.id === a.voucher)
          return (
            <div key={i} className="flex flex-wrap items-center gap-2 border-t py-1">
              {scans.size > 1 && (
                <span className="text-xs text-muted-foreground">
                  {scan?.period} · v{scan?.version}
                </span>
              )}
              {v ? (
                <Button variant="link" className="h-auto p-0" onClick={() => p.go('journal', v.id)}>
                  {voucherLabel(v, scan?.period ?? period.id, voucherText[locale])}
                </Button>
              ) : (
                a.voucher
              )}
              <span className="text-xs tabular-nums">{money(a.amount)}</span>
              {a.released ? (
                <span className="text-xs text-muted-foreground">{t(...remoteText.documents.released)}</span>
              ) : (
                writable &&
                a.file === file.id &&
                v &&
                ['draft', 'returned'].includes(v.status) && (
                  <Button size="xs" variant="ghost" onClick={() => open('unlink:' + v.id)}>
                    {t(...remoteText.documents.unlinkAllocation)}
                  </Button>
                )
              )}
            </div>
          )
        })}
      </div>
      <div className="space-y-2 border-t pt-3">
        <b>
          {t(...remoteText.documents.downloadRequests)} · {file.downloads.length}
        </b>
        {file.downloads.map((item) => (
          <div key={item.revision} className="text-xs text-muted-foreground">
            {item.actor} · {t(...remoteText.documents.bookRevision)}
            {item.revision}
          </div>
        ))}
      </div>
      {mode === 'review' && (
        <ActionDialog
          title={t(...remoteText.documents.reviewDocument)}
          detail={[
            file.business,
            file.fileName,
            t(
              ...remoteText.documents.downloadAndInspectTheContentTheDigestOnlyChecksFileIntegrity
            )
          ].join(' · ')}
          close={close}
          cancel={t(...remoteText.app.cancel)}
          action={t(...remoteText.documents.recordDecision)}
          disabled={!reason.trim() || (approved === 'ok' && possible.some((f) => !confirmed.includes(f.id)))}
          submit={() =>
            run({
              type: 'review',
              file: file.id,
              approved: approved === 'ok',
              reason: reason.trim(),
              checkedAgainst: approved === 'ok' ? possible.map((f) => f.id) : undefined
            })
          }
        >
          <Choice
            label={t(...remoteText.documents.reviewOutcome)}
            value={approved}
            change={status}
            options={[
              ['ok', t(...remoteText.documents.verified)],
              ['reject', t(...remoteText.documents.replacementNeeded)]
            ]}
          />
          {approved === 'ok' &&
            possible.map((f) => (
              <Label key={f.id} className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={confirmed.includes(f.id)}
                  onCheckedChange={(checked) =>
                    ack(checked === true ? [...confirmed, f.id] : confirmed.filter((id) => id !== f.id))
                  }
                />
                <span>
                  {t(...remoteText.documents.checkedAndConfirmedDistinctFrom)} · {f.period} · {f.business} ·{' '}
                  {f.id} · {money(f.amount)}
                </span>
              </Label>
            ))}
          <Label className="fn-label">
            {t(...remoteText.documents.reviewNotes)}
            <Textarea
              aria-label={t(...remoteText.documents.reviewNotes)}
              maxLength={240}
              value={reason}
              onChange={(e) => note(e.target.value.replace(/[\r\n]+/g, ' '))}
            />
          </Label>
        </ActionDialog>
      )}
      {mode === 'download' && (
        <Confirm
          locale={locale}
          heading={t(...remoteText.documents.downloadPrivateFile)}
          close={close}
          action={download}
          approve={t(...remoteText.documents.confirmDownload)}
        >
          {file.fileName} ·{' '}
          {t(
            ...remoteText.documents.thisRequestWillBeLoggedKeepTheFileWithinAuthorizedScope
          )}
        </Confirm>
      )}
      {mode?.startsWith('unlink:') && (
        <Confirm
          locale={locale}
          heading={t(...remoteText.documents.removeThisAllocation)}
          close={close}
          action={() => run({ type: 'unassign', file: file.id, voucher: mode.slice(7) })}
          approve={t(...remoteText.cashbook.confirmUnlink)}
        >
          {t(...remoteText.documents.theDocumentVoucherAndHistoryArePreserved)}
        </Confirm>
      )}
      {mode === 'assign' && (
        <ActionDialog
          title={t(...remoteText.documents.allocateToVoucher)}
          detail={[file.business, period.id, t(...remoteText.documents.linksOnlyNoNewPostings)].join(' · ')}
          close={close}
          cancel={t(...remoteText.app.cancel)}
          disabled={!canAssign}
          action={t(...remoteText.documents.confirmAllocation)}
          submit={() => {
            if (canAssign && fen !== null) void run({ type: 'assign', file: file.id, voucher: target, amount: fen })
          }}
        >
          {!choices.length ? (
            <p className="text-sm">{t(...remoteText.documents.noEligibleVouchersThisPeriod)}</p>
          ) : (
            <Choice
              className="w-full"
              label={t(...remoteText.documents.selectVoucher)}
              value={target}
              change={(id) => {
                pick(id)
                const v = choices.find((v) => v.id === id)
                if (v) edit(decimal(allocationLimit(state, file, v)))
              }}
              options={choices.map((v) => [
                v.id,
                voucherLabel(v, period.id, voucherText[locale]) + ' · ' + v.summary.slice(0, 40)
              ])}
            />
          )}
          {selected && (
            <>
              <Label className="fn-label">
                {t(...remoteText.documents.allocatedAmountCny)}
                <Input
                  value={amount}
                  inputMode="decimal"
                  disabled={!file.amount}
                  onChange={(e) => edit(e.target.value)}
                />
              </Label>
              <p className="text-xs text-muted-foreground">
                {t(...remoteText.documents.limit)}
                {money(allowance)}
              </p>
            </>
          )}
        </ActionDialog>
      )}
    </section>
  )
}

export function Documents(p: FinanceProps) {
  const { book, period, locale } = p,
    t = tr(locale)
  const state = book.documents ?? emptyDocuments()
  const [search, query] = useState(''),
    [active, select] = useState(''),
    [upload, setUpload] = useState<Original | 'new'>()
  const [bankTab, tab] = useState(p.focus === 'bank')
  const bank = !book.team?.as && bankTab
  const writable =
    !book.team?.as && book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const scope = state.files.filter((f) => f.period === period.id)
  const focusVoucher = period.vouchers.find((v) => v.id === p.focus)
  const assigned = scope.filter((f) =>
    state.allocations.some((a) => a.file === f.id && !a.released && a.voucher === p.focus)
  )
  const files = scope
    .filter((f) =>
      [f.business, f.fileName, f.id, f.digest].some((s) => normalizeDocument(s).includes(normalizeDocument(search)))
    )
    .reverse()
  const file =
    files.find((f) => f.id === active) ??
    files.find((f) => state.allocations.some((a) => a.file === f.id && !a.released && a.voucher === p.focus)) ??
    files[0]
  if (book.team?.as && !book.documents) return <p>{t(...remoteText.documents.noAccessToOriginals)}</p>
  if (!book.active || period.status === 'future')
    return <p>{t(...remoteText.documents.activateTheLedgerAndChooseAnAvailablePeriod)}</p>
  return (
    <div className="@container space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={bank ? 'ghost' : 'secondary'} size="sm" onClick={() => tab(false)}>
          {t(...remoteText.documents.documentFiles)} ({scope.length})
        </Button>
        {!book.team?.as && (
          <Button variant={bank ? 'secondary' : 'ghost'} size="sm" onClick={() => tab(true)}>
            {t(...remoteText.banking.bankDrafts)}
          </Button>
        )}
        {!writable && <Badge variant="secondary">{t(...remoteText.cashbook.readOnly)}</Badge>}
        {!bank && writable && (
          <Button size="sm" className="ml-auto" onClick={() => setUpload('new')}>
            <Icon icon={FileAddIcon} />
            {t(...remoteText.documents.uploadDocument)}
          </Button>
        )}
      </div>
      {bank ? (
        <BankDrafts p={p} writable={writable} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {t(...remoteText.documents.bookOwnerOnlyDownloadRequestsAreLogged)}
            </span>
            <span>
              {t(...remoteText.documents.storage)}
              {Math.ceil(state.files.reduce((n, f) => n + f.size, 0) / 1024)} / 1024 KiB
            </span>
          </div>
          {focusVoucher && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
              <Button variant="link" size="xs" onClick={() => p.go('journal', focusVoucher.id)}>
                {voucherLabel(focusVoucher, period.id, voucherText[locale])}
              </Button>
              <span>
                {t(...remoteText.documents.linkedFiles)} · {assigned.length}
              </span>
              {assigned.map((f) => (
                <Button
                  key={f.id}
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    query('')
                    select(f.id)
                  }}
                >
                  {f.id} · v{f.version}
                </Button>
              ))}
            </div>
          )}
          <div className="grid min-w-0 gap-4 @min-[750px]:grid-cols-[minmax(0,1.2fr)_minmax(300px,1fr)]">
            <div className="min-w-0 space-y-3">
              <div className="relative">
                <Icon icon={Search01Icon} className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
                <Input
                  aria-label={t(...remoteText.documents.searchFiles)}
                  placeholder={t(...remoteText.documents.referenceFilenameOrDigest)}
                  value={search}
                  onChange={(e) => query(e.target.value)}
                  className="pl-9"
                />
              </div>
              {!files.length ? (
                <div className="rounded-lg border border-dashed px-4 py-10 text-center text-muted-foreground">
                  {scope.length
                    ? t(...remoteText.documents.noMatchingFiles)
                    : t(
                        ...remoteText.documents.noFilesYetUploadReceiptsInvoicesOrContracts
                      )}
                </div>
              ) : (
                <div className="divide-y rounded-lg border">
                  {files.map((f) => (
                    <Button
                      key={f.id}
                      variant="ghost"
                      aria-pressed={file?.id === f.id}
                      onClick={() => select(f.id)}
                      className={cn(
                        'grid h-auto w-full min-w-0 justify-stretch gap-2 rounded-none px-3 py-3 text-left',
                        file?.id === f.id && 'bg-primary/5'
                      )}
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="truncate font-medium">{f.business}</span>
                        <span className="text-xs text-muted-foreground">v{f.version}</span>
                        <Status file={f} locale={locale} />
                      </span>
                      <span className="flex min-w-0 justify-between gap-2 text-xs text-muted-foreground">
                        <span className="truncate">
                          {kinds(locale)[f.kind]} · {f.fileName}
                        </span>
                        <span className="tabular-nums">{f.amount ? money(f.amount) : '—'}</span>
                      </span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
            {file && <Details key={file.id} {...{ p, file, writable }} onVersion={() => setUpload(file)} />}
          </div>
        </>
      )}
      {upload && (
        <Upload
          key={upload === 'new' ? 'new' : upload.id}
          p={p}
          prior={upload === 'new' ? undefined : upload}
          close={() => setUpload(undefined)}
          revise={setUpload}
          complete={(id) => {
            setUpload(undefined)
            query('')
            select(id)
          }}
        />
      )}
    </div>
  )
}

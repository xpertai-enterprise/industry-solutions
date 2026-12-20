import { useMemo, useRef, useState } from 'react'
import { Badge, Button, Icon, Input, Label, Textarea, cn } from '@xpert-ai/shadcn-ui'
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
    receipt: t('银行回单', 'Bank receipt'),
    invoice: t('发票', 'Invoice'),
    contract: t('合同', 'Contract'),
    acceptance: t('验收资料', 'Acceptance'),
    other: t('其他', 'Other')
  }
}
const kindKeys: DocumentKind[] = ['receipt', 'invoice', 'contract', 'acceptance', 'other']
function Status({ file, locale }: { file: Original; locale: Locale }) {
  const t = tr(locale)
  return (
    <Badge variant={!file.review ? 'secondary' : file.review.approved ? 'success' : 'warning'}>
      {!file.review
        ? t('待核查', 'Pending review')
        : file.review.approved
          ? t('已核验', 'Verified')
          : t('需补件', 'Replacement needed')}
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
      ? t('同一文件已归档于 ', 'Already stored as ') + duplicate.period + ' · ' + duplicate.id
      : previous && !prior
        ? t(
            '该业务编号已有扫描件。如需补件，请选择原件后追加版本。',
            'Reference already exists. Choose that file and add a version.'
          )
        : fen === null
          ? t('请输入正确金额。', 'Enter a valid amount.')
          : file && state.files.reduce((a, f) => a + f.size, file.size) > BOOK_LIMIT
            ? t('账簿附件超过 1 MiB。', 'This book would exceed 1 MiB.')
            : business.trim().length > 100
              ? t('业务编号过长。', 'Reference too long.')
              : '')
  const blocked = busy || !!problem || !file || !business.trim() || fen === null
  const load = async (f?: File) => {
    const rev = ++token.current
    setFile(undefined)
    show('')
    setBusy(false)
    if (!f) return
    if (f.size > FILE_LIMIT || !f.size)
      return show(t('请选择不超过 60 KiB 的非空文件。', 'Choose a nonempty file up to 60 KiB.'))
    setBusy(true)
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      if (token.current !== rev) return
      let raw = ''
      for (const n of bytes) raw += String.fromCharCode(n)
      const data = btoa(raw)
      const meta = inspectDocument(f.name, data)
      if (!meta || f.name.length > 120)
        return show(t('请核对文件名、实际格式或 UTF-8 编码。', 'Check the name, actual format, or UTF-8 encoding.'))
      setFile({ fileName: f.name, data, ...meta })
    } catch {
      if (token.current === rev) show(t('读取文件失败。', 'Could not read the file.'))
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
      title={prior ? t('追加原件版本', 'Add document version') : t('上传原件', 'Upload document')}
      cancel={t('取消', 'Cancel')}
      close={close}
      action={t('确认上传', 'Upload file')}
      disabled={blocked}
      submit={submit}
      detail={[
        book.company,
        book.name,
        period.id,
        t('仅使用演练资料。上传不会生成凭证。', 'Use practice data only. Uploading does not create vouchers.')
      ].join(' · ')}
    >
      <div className="grid min-w-0 gap-3">
        <Label className="fn-label">
          {t('选择文件', 'Choose file')}
          <Input
            type="file"
            accept=".txt,.xml,.csv,.png,.jpg,.jpeg,.pdf"
            onChange={(e) => void load(e.target.files?.[0])}
          />
        </Label>
        <p className="text-xs leading-5 text-muted-foreground">
          {t(
            '每个文件最多 60 KiB，支持 PDF、PNG、JPEG 和 UTF-8 的 TXT、XML、CSV。',
            'Up to 60 KiB per file. PDF, PNG, JPEG or UTF-8 TXT, XML and CSV.'
          )}
        </p>
        {possible.length > 0 && (
          <p className="bn-warning">
            {t('疑似重复，请核查后决定是否改为追加版本', 'Possible duplicates · Check before creating another record')}{' '}
            · {possible.map((f) => f.business + ' (' + f.period + ')').join(' · ')}
          </p>
        )}
        {file && <div className="break-all rounded-lg bg-muted p-2 font-mono text-xs">SHA-256 · {file.digest}</div>}
        <Label className="fn-label">
          {t('业务编号', 'Business reference')}
          <Input disabled={!!prior} maxLength={100} value={business} onChange={(e) => setBusiness(e.target.value)} />
        </Label>
        <div className="grid grid-cols-2 gap-2">
          <div className="fn-label">
            {t('原件类型', 'Document type')}
            <Choose
              cls="w-full"
              disabled={!!prior}
              label={t('原件类型', 'Document type')}
              value={kind}
              choices={Object.entries(kinds(locale))}
              change={(s) => {
                const key = kindKeys.find((k) => k === s)
                if (key) change(key)
              }}
            />
          </div>
          <Label className="fn-label">
            {t('单据金额（元）', 'Amount (CNY)')}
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
                '保留旧版和分配记录，新版本需重新核查。',
                'Prior versions and allocations stay on file. Verify each new version.'
              )
            : t(
                '金额留空表示仅作佐证，不分摊金额。',
                'Leave blank for supporting documents without a monetary allocation.'
              )}
        </p>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
        {previous && !prior && !duplicate && (
          <Button size="sm" variant="outline" onClick={() => revise(previous)}>
            {previous.period} · {previous.id} · {t('追加版本并重新选文件', 'Add version and reselect file')}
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
      p.notify(t('已登记下载请求，请检查浏览器下载权限。', 'Download request logged. Check browser permissions.'))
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
            ? t('文件摘要一致', 'Digest verified')
            : t('文件不可用或摘要不一致。', 'File unavailable or digest mismatch.')}
        </p>
      </div>
      {checked && (
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer">{t('查看原件', 'Preview original')}</summary>
          {/\.(png|jpe?g)$/i.test(file.fileName) ? (
            <img
              className="max-h-80 max-w-full object-contain"
              src={'data:image/' + (/\.png$/i.test(file.fileName) ? 'png' : 'jpeg') + ';base64,' + file.data}
              alt={file.fileName}
            />
          ) : /\.pdf$/i.test(file.fileName) ? (
            <p>
              {t('PDF 只显示档案信息，有导出权限可下载核对。', 'PDF metadata only. Download requires export access.')}
            </p>
          ) : (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all">
              {new TextDecoder().decode(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)))}
            </pre>
          )}
        </details>
      )}
      {!file.review && possible.length > 0 && (
        <p className="bn-warning">
          {t('疑似同一业务，请核对类别、金额和编号', 'Review potential duplicates by type, amount and reference')} ·{' '}
          {possible.map((f) => f.business + ' / ' + f.id).join(' · ')}
        </p>
      )}
      {file.review?.checkedAgainst && (
        <p className="text-xs">
          {t('核对后确认独立单据', 'Confirmed distinct from')} · {file.review.checkedAgainst.join(' · ')}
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
            {t('核查原件', 'Review file')}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={!checked || p.canExport === false}
          onClick={() => open('download')}
        >
          <Icon icon={Download01Icon} />
          {t('下载原件', 'Download')}
        </Button>
        {writable && latest && (
          <Button variant="outline" size="sm" onClick={onVersion}>
            {t('追加版本', 'Add version')}
          </Button>
        )}
      </div>
      <div className="space-y-2 border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <b>{t('凭证用途', 'Voucher links')}</b>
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
              {t('分配凭证', 'Allocate')}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {file.amount
            ? [
                t('单据金额 ', 'Document ') + money(file.amount),
                t('各版合计剩余 ', 'Available across versions ') + money(remaining)
              ].join(' · ')
            : t('仅作佐证', 'Supporting file only')}
        </p>
        {invoice && (
          <div className="flex flex-wrap items-center gap-1 text-xs">
            {t('子账关联凭证', 'Subledger voucher')}
            <Button variant="link" className="h-auto p-0" onClick={() => p.go('journal', invoice.voucherId)}>
              {invoice.voucherId}
            </Button>
            <span>
              {invoice.amount !== file.amount
                ? t('票面金额与子账不符，请核对原件。', 'Invoice total differs from the subledger. Check the original.')
                : t('同票号各版本仅可分配给这张凭证。', 'All scans of this invoice are reserved for this voucher.')}
            </span>
          </div>
        )}
        {!invoice && !used.length && (
          <p className="text-xs text-muted-foreground">{t('此单据尚未分配。', 'No links for this document.')}</p>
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
                <span className="text-xs text-muted-foreground">{t('已解除', 'Released')}</span>
              ) : (
                writable &&
                a.file === file.id &&
                v &&
                ['draft', 'returned'].includes(v.status) && (
                  <Button size="xs" variant="ghost" onClick={() => open('unlink:' + v.id)}>
                    {t('解除分配', 'Unlink')}
                  </Button>
                )
              )}
            </div>
          )
        })}
      </div>
      <div className="space-y-2 border-t pt-3">
        <b>
          {t('下载请求记录', 'Download requests')} · {file.downloads.length}
        </b>
        {file.downloads.map((item) => (
          <div key={item.revision} className="text-xs text-muted-foreground">
            {item.actor} · {t('账簿版本 ', 'Book revision ')}
            {item.revision}
          </div>
        ))}
      </div>
      {mode === 'review' && (
        <ActionDialog
          title={t('核查原件', 'Review document')}
          detail={[
            file.business,
            file.fileName,
            t(
              '请下载并核对文件内容。摘要一致仅说明文件未改变。',
              'Download and inspect the content. The digest only checks file integrity.'
            )
          ].join(' · ')}
          close={close}
          cancel={t('取消', 'Cancel')}
          action={t('确认核查', 'Record decision')}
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
            label={t('核查结果', 'Review outcome')}
            value={approved}
            change={status}
            options={[
              ['ok', t('核验通过', 'Verified')],
              ['reject', t('需补件', 'Replacement needed')]
            ]}
          />
          {approved === 'ok' &&
            possible.map((f) => (
              <label key={f.id} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed.includes(f.id)}
                  onChange={(e) => ack(e.target.checked ? [...confirmed, f.id] : confirmed.filter((id) => id !== f.id))}
                />
                <span>
                  {t('已核对，确为独立单据', 'Checked and confirmed distinct from')} · {f.period} · {f.business} ·{' '}
                  {f.id} · {money(f.amount)}
                </span>
              </label>
            ))}
          <Label className="fn-label">
            {t('核查意见', 'Review notes')}
            <Textarea
              aria-label={t('核查意见', 'Review notes')}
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
          heading={t('下载受控原件？', 'Download private file?')}
          close={close}
          action={download}
          approve={t('确认下载', 'Confirm download')}
        >
          {file.fileName} ·{' '}
          {t(
            '请求将记入账簿。请仅在授权范围内保管和使用。',
            'This request will be logged. Keep the file within authorized scope.'
          )}
        </Confirm>
      )}
      {mode?.startsWith('unlink:') && (
        <Confirm
          locale={locale}
          heading={t('解除该分配？', 'Remove this allocation?')}
          close={close}
          action={() => run({ type: 'unassign', file: file.id, voucher: mode.slice(7) })}
          approve={t('确认解除', 'Unlink')}
        >
          {t('保留凭证、原件与历史记录。', 'The document, voucher and history are preserved.')}
        </Confirm>
      )}
      {mode === 'assign' && (
        <ActionDialog
          title={t('分配凭证', 'Allocate to voucher')}
          detail={[file.business, period.id, t('只建立关联，不新增分录。', 'Links only. No new postings.')].join(' · ')}
          close={close}
          cancel={t('取消', 'Cancel')}
          disabled={!canAssign}
          action={t('确认分配', 'Allocate')}
          submit={() => {
            if (canAssign && fen !== null) void run({ type: 'assign', file: file.id, voucher: target, amount: fen })
          }}
        >
          {!choices.length ? (
            <p className="text-sm">{t('本期没有可分配的凭证。', 'No eligible vouchers this period.')}</p>
          ) : (
            <Choice
              className="w-full"
              label={t('选择凭证', 'Select voucher')}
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
                {t('分配金额（元）', 'Allocated amount (CNY)')}
                <Input
                  value={amount}
                  inputMode="decimal"
                  disabled={!file.amount}
                  onChange={(e) => edit(e.target.value)}
                />
              </Label>
              <p className="text-xs text-muted-foreground">
                {t('本次最多 ', 'Limit ')}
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
  if (book.team?.as && !book.documents) return <p>{t('未授权查看原件。', 'No access to originals.')}</p>
  if (!book.active || period.status === 'future')
    return <p>{t('请先启用账簿并选择已开放期间。', 'Activate the ledger and choose an available period.')}</p>
  return (
    <div className="@container space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={bank ? 'ghost' : 'secondary'} size="sm" onClick={() => tab(false)}>
          {t('原件档案', 'Document files')} ({scope.length})
        </Button>
        {!book.team?.as && (
          <Button variant={bank ? 'secondary' : 'ghost'} size="sm" onClick={() => tab(true)}>
            {t('流水制证', 'Bank drafts')}
          </Button>
        )}
        {!writable && <Badge variant="secondary">{t('本期只读', 'Read only')}</Badge>}
        {!bank && writable && (
          <Button size="sm" className="ml-auto" onClick={() => setUpload('new')}>
            <Icon icon={FileAddIcon} />
            {t('上传原件', 'Upload document')}
          </Button>
        )}
      </div>
      {bank ? (
        <BankDrafts p={p} writable={writable} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {t('仅账簿所有者可查看原件。下载请求会留痕。', 'Book owner only. Download requests are logged.')}
            </span>
            <span>
              {t('全账已用 ', 'Storage ')}
              {Math.ceil(state.files.reduce((n, f) => n + f.size, 0) / 1024)} / 1024 KiB
            </span>
          </div>
          {focusVoucher && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
              <Button variant="link" size="xs" onClick={() => p.go('journal', focusVoucher.id)}>
                {voucherLabel(focusVoucher, period.id, voucherText[locale])}
              </Button>
              <span>
                {t('关联原件', 'Linked files')} · {assigned.length}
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
                  aria-label={t('搜索原件', 'Search files')}
                  placeholder={t('业务编号、文件名、摘要值', 'Reference, filename or digest')}
                  value={search}
                  onChange={(e) => query(e.target.value)}
                  className="pl-9"
                />
              </div>
              {!files.length ? (
                <div className="rounded-lg border border-dashed px-4 py-10 text-center text-muted-foreground">
                  {scope.length
                    ? t('没有匹配文件。', 'No matching files.')
                    : t(
                        '本期暂无原件。可上传回单、发票或合同。',
                        'No files yet. Upload receipts, invoices or contracts.'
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

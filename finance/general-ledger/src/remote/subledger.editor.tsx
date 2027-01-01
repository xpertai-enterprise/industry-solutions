import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Button, Checkbox, Input, Label, Textarea } from '@xpert-ai/shadcn-ui'
import { money, decimal } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import {
  payrollBasis,
  invoiceEvidence,
  settlementChoices,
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
  const [source, setSource] = useState('')
  const [reason, setReason] = useState('')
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
  const original = invoice && preview?.ok ? invoiceEvidence(book, preview.row) : undefined
  const blocked =
    original?.status === 'amount' ||
    original?.status === 'rejected' ||
    (kind === 'supplement' && original?.status === 'pending')
  const retain = async () => {
    if (
      !source ||
      busy ||
      !preview?.ok ||
      !parsed.success ||
      !('format' in parsed.data) ||
      parsed.data.format === 'manual' ||
      book.team?.as
    )
      return
    const bytes = new TextEncoder().encode(source)
    if (bytes.length > 60 * 1024) {
      setIssue(t(...remoteText.subledger.editor.originalsAreLimitedTo60Kib))
      return
    }
    setBusy(true)
    try {
      const encoded = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
      if (
        await p.run({
          type: 'documents',
          op: {
            type: 'upload',
            kind: 'invoice',
            business: preview.row.ref,
            amount: preview.row.amount,
            fileName: parsed.data.format === 'xml' ? 'invoice.xml' : 'invoice.json.txt',
            data: encoded
          }
        })
      )
        setSource('')
    } finally {
      setBusy(false)
    }
  }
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
          ...remoteText.subledger.editor.checkTheSingleInvoiceFormatDateAndTaxTotals
        )
      )
      return
    }
    if (kind === 'supplement' && parsed.party !== values.party) {
      setIssue(t(...remoteText.subledger.editor.partyDiffersFromTheSelectedVoucher))
      return
    }
    update(parsed)
    setSource(text)
    setExpand(false)
    setRaw('')
  }
  const example = JSON.stringify({
    invoiceNumber: 'FP-001',
    buyer: t(...remoteText.subledger.editor.customerA),
    seller: t(...remoteText.subledger.editor.vendorB),
    date: monthEnd(period.id),
    gross: '106.00',
    tax: '6.00',
    net: '100.00'
  })
  const hints: Partial<Record<Action, string>> = {
    issue: t(
      ...remoteText.subledger.editor.useOnlyForANewCreditSaleAttachLateInvoicesToPriorRevenue
    ),
    expense: t(
      ...remoteText.subledger.editor.grossAdministrationExpenseAgainstOtherPayablesNoInputTaxCredit
    ),
    supplement: t(
      ...remoteText.subledger.editor.allocateAgainstAPostedReceivableOrPayableNoNewJournalOrTaxAdjustment
    ),
    payroll: t(
      ...remoteText.subledger.editor.oneMonthlyTotalMatchAnExistingPostedAccrualByDateAndAmountNoEmployeeDetails
    ),
    pay: t(
      ...remoteText.subledger.editor.checkTheBankReceiptAndNetPayThisEntrySendsNoPayment
    ),
    asset: t(
      ...remoteText.subledger.editor.straightLineDepreciateNextMonthOrAmortizeFromAcquisition
    ),
    count: t(
      ...remoteText.subledger.editor.useTheApprovedCountDifferencesUseCurrentAverageCostAndOffsetAdministrativeExpenses
    ),
    credit: t(
      ...remoteText.subledger.editor.enterPositiveValuesThisChangesTheLateInvoiceRegisterOnly
    ),
    change: t(
      ...remoteText.subledger.editor.accrueThisMonthFirstRevisedEstimatesApplyToFuturePeriodsOnly
    ),
    recourse: t(
      ...remoteText.subledger.editor.reclassifyTheUnpaidBalanceToReceivablesRecordActualRecoverySeparately
    ),
    redeem: t(...remoteText.subledger.editor.enterActualProceedsPartialCollectionsAreSupported),
    receipt: t(
      ...remoteText.subledger.editor.enterCostBeforeTaxPartialReceiptsCanShareAPurchaseOrder
    ),
    sale: t(
      ...remoteText.subledger.editor.enterSalesBeforeTaxCostUsesTheMovingWeightedAveragePerWarehouseAndSku
    ),
    bill: t(...remoteText.subledger.editor.reclassifiesCustomerReceivablesNoBankReceipt),
    retire: t(
      ...remoteText.subledger.editor.scrappingWithNoProceedsOrSalvageNetLossGoesToNonOperatingExpenses
    ),
    discount: t(
      ...remoteText.subledger.editor.useOnlyForASettledNonRecourseDiscountThatQualifiesForDerecognition
    )
  }
  return (
    <ActionDialog
      title={
        kind === 'depreciate' && root?.event.kind === 'asset' && root.event.category === 'intangible'
          ? t(...remoteText.subledger.editor.amortize)
          : action[kind]
      }
      detail={[
        root?.ref,
        hints[kind] ??
          t(
            ...remoteText.subledger.editor.verifyTheSourceBeforeRegisteringAndGeneratingASeparateDraft
          )
      ]
        .filter(Boolean)
        .join(' · ')}
      cancel={t(...remoteText.app.cancel)}
      close={() => {
        if (!busy) close()
      }}
      wide
      action={t(...remoteText.subledger.editor.register)}
      submit={save}
      disabled={!preview?.ok || busy || blocked}
    >
      {kind === 'asset' && (
        <Choose
          label={t(...remoteText.subledger.editor.assetCategory)}
          choices={[
            ['fixed', t(...remoteText.subledger.editor.fixedAsset)],
            ['intangible', t(...remoteText.subledger.editor.intangibleAsset)]
          ]}
          value={values.category ?? 'fixed'}
          change={(category) => update({ category })}
        />
      )}
      {kind === 'supplement' &&
        (choices.length ? (
          <Choose
            label={t(...remoteText.subledger.editor.originalVoucher)}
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
              [x.voucher.date, x.voucher.number, x.party, t(...remoteText.subledger.editor.available) + ' ' + money(x.available)].join(' · ')
            ])}
            cls="w-full min-w-0 text-sm"
          />
        ) : (
          <p className="text-amber-700">
            {t(...remoteText.subledger.editor.noEligiblePostedReceivablesOrPayables)}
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
              {t(...remoteText.subledger.editor.readXmlJson)}
            </Button>
            <span className="text-muted-foreground">
              {values.format && values.format !== 'manual'
                ? values.format.toUpperCase() + ' · ' + t(...remoteText.subledger.editor.checkFields)
                : t(...remoteText.subledger.editor.parsedLocallyOwnersCanSaveOriginalsSeparately)}
            </span>
          </div>
          {expand && (
            <>
              <Label className="grid gap-1">
                {t(...remoteText.subledger.editor.chooseASampleInvoice)}
                <Input
                  type="file"
                  accept=".xml,.json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    if (file.size > 262144) {
                      setIssue(t(...remoteText.subledger.editor.fileExceeds256Kb))
                      return
                    }
                    try {
                      importInvoice(await file.text())
                    } catch {
                      setIssue(t(...remoteText.subledger.editor.readFailed))
                    }
                  }}
                />
              </Label>
              <Textarea
                aria-label={t(...remoteText.subledger.editor.invoiceSource)}
                rows={3}
                placeholder={example}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setRaw(example)}>
                  {t(...remoteText.banking.forms.fillExample)}
                </Button>
                <Button size="sm" onClick={() => importInvoice(raw)} disabled={!raw.trim()}>
                  {t(...remoteText.subledger.editor.extractFields)}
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
          {t(...remoteText.subledger.editor.fillExamplePayroll)}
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
      {invoice && preview?.ok && !book.team?.as && (
        <div className="grid gap-2 text-xs">
          {source && values.format !== 'manual' && !original?.current && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={retain} disabled={busy}>
                {t(...remoteText.subledger.editor.saveOriginalSeparately)}
              </Button>
              <span>
                {t(...remoteText.subledger.editor.upTo60KibRetainedIfRegistrationIsCancelled)}
              </span>
            </div>
          )}
          {original?.current && (
            <span>
              {original.current.id +
                ' · ' +
                (original.status === 'approved'
                  ? t(...remoteText.subledger.editor.verifiedOriginal)
                  : original.status === 'pending'
                    ? t(...remoteText.subledger.editor.verifyBeforeDraftingOrAttaching)
                    : t(...remoteText.subledger.editor.reviewRejectedOrMismatchedOriginal))}
            </span>
          )}
          {original?.status === 'pending' && original.current?.period === period.id && (
            <div className="flex flex-wrap gap-2">
              <Input
                className="flex-1 min-w-32"
                maxLength={240}
                aria-label={t(...remoteText.subledger.editor.reviewBasis)}
                placeholder={t(...remoteText.subledger.editor.internalReviewBasis)}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!reason.trim() || busy}
                onClick={async () => {
                  if (!original.current) return
                  setBusy(true)
                  try {
                    await p.run({
                      type: 'documents',
                      op: { type: 'review', file: original.current.id, reason: reason.trim(), approved: true }
                    })
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {t(...remoteText.subledger.editor.confirmInternalReview)}
              </Button>
            </div>
          )}
        </div>
      )}
      {kind === 'settle' && root && settlementChoices(book, period, root, values.date).length > 0 && (
        <div className="rounded-md border p-3 space-y-2 text-xs">
          <p>
            {t(
              ...remoteText.subledger.editor.samePartySettlementTheTopAmountAppliesToTheSourceOnlyEnterAdditionalAllocationsBelow
            )}
          </p>
          {settlementChoices(book, period, root, values.date).map((item) => (
            <Label key={item.id} className="flex justify-between flex-wrap">
              {item.ref + ' · ' + money(item.remaining)}
              <Input
                aria-label={t(...remoteText.subledger.editor.additional) + item.ref}
                className="w-36"
                value={values['also-' + item.id] ?? ''}
                inputMode="decimal"
                placeholder="0.00"
                onChange={(e) => update({ ['also-' + item.id]: e.target.value })}
              />
            </Label>
          ))}
        </div>
      )}
      {preview?.ok && kind === 'count' && preview.row.stock && (
        <div className="text-sm">
          {t(...remoteText.subledger.editor.unitAdjustment) + preview.row.stock.quantity + ' · ' + money(preview.row.stock.value)}
        </div>
      )}
      {kind === 'discount' && (
        <Label>
          <Checkbox
            checked={values.confirm === 'yes'}
            onCheckedChange={(v) => update({ confirm: v === true ? 'yes' : 'no' })}
          />
          {t(...remoteText.subledger.editor.netReceiptAndNonRecourseTermsChecked)}
        </Label>
      )}
      <div className="rounded-md bg-muted/70 p-3 text-xs leading-5">
        {parsed.success && parsed.data.kind === 'payroll' && (
          <p className="mb-2 font-medium">
            {t(...remoteText.subledger.editor.grossPrefix) +
              money(payrollBasis(parsed.data).gross) +
              ' · ' +
              t(...remoteText.subledger.editor.net) +
              money(payrollBasis(parsed.data).net)}
          </p>
        )}
        {preview?.ok ? (
          preview.row.draft ? (
            <Preview context={p} entries={preview.row.draft.entries} />
          ) : (
            <p>
              {[linked?.number, t(...remoteText.subledger.editor.referenceOnlyNoNewPosting)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )
        ) : (
          <p role="status" className={preview ? 'text-destructive' : 'text-muted-foreground'}>
            {preview?.message ??
              t(
                ...remoteText.subledger.editor.fillRequiredFieldsForAPreviewUseCentsAndWholeQuantities
              )}
          </p>
        )}
      </div>
    </ActionDialog>
  )
}

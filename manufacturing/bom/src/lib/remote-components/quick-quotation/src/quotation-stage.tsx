import * as React from 'react'
import { Download01Icon, LockIcon, ShieldCheckIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Card, CardContent } from '@xpert-ai/shadcn-ui'
import { QuickQuotationWorkbook, type QuickQuotationWorkbookModel } from './quick-quotation-workbook'
import { createRemoteI18n, defineRemoteMessages, formatRemoteDate, type RemoteLocale } from '../../i18n'

type Locale = RemoteLocale

export interface QuotationStageData {
  model?: QuickQuotationWorkbookModel
  status?: string
  lockedAt?: string
  costingRevisionId?: string
}

export interface QuotationStageProps {
  mode: 'version' | 'locked'
  locale: Locale
  data: QuotationStageData
  busy: boolean
  onLock: () => void
  onDownload: () => void | Promise<void>
}

const COPY = defineRemoteMessages({
  'en-US': {
    versionTitle: 'Quotation revision review',
    versionDescription: 'Review the priced revision below. It is not an official deliverable until it is locked.',
    versionBadge: 'Review revision',
    lock: 'Lock as official output',
    lockedTitle: 'Official locked output',
    lockedDescription: 'This immutable revision is the official deliverable. Further changes require a new quotation revision.',
    lockedBadge: 'Immutable',
    pendingTitle: 'Quotation output is not locked',
    pendingDescription: 'Return to the quotation revision, verify the content, then lock it before downloading the official output.',
    quotationNo: 'Quotation no.',
    revision: 'Revision',
    costingRevision: 'Costing revision',
    total: 'Official total',
    lockedAt: 'Locked at',
    download: 'Download official Excel',
    preview: 'Locked workbook preview',
    unavailable: 'Generate a quotation revision after locking the costing revision.'
  },
  'zh-Hans': {
    versionTitle: '报价版本审核',
    versionDescription: '核对下方已定价的报价修订。锁定前它不是可对外交付的正式报价。',
    versionBadge: '审核修订',
    lock: '锁定为正式输出',
    lockedTitle: '正式锁定输出',
    lockedDescription: '此修订已经冻结，是可下载交付的正式版本；后续调整必须创建新的报价修订。',
    lockedBadge: '不可变',
    pendingTitle: '报价尚未锁定',
    pendingDescription: '请回到“报价版本”核对内容并锁定，之后才能下载正式输出。',
    quotationNo: '报价单号',
    revision: '修订',
    costingRevision: '成本版本',
    total: '正式含税合计',
    lockedAt: '锁定时间',
    download: '下载正式 Excel',
    preview: '锁定工作簿预览',
    unavailable: '请先锁定成本版本并生成报价修订。'
  }
})

export function QuotationStage({ mode, locale, data, busy, onLock, onDownload }: QuotationStageProps): React.ReactElement {
  const text = createRemoteI18n(COPY, locale).messages
  const locked = data.status === 'locked'

  if (!data.model) {
    return <div className="qq-stage-empty"><Icon icon={ShieldCheckIcon} size={28}/><strong>{text.unavailable}</strong></div>
  }

  if (mode === 'locked' && !locked) {
    return <div className="qq-locked-pending">
      <Card>
        <CardContent className="qq-locked-pending-content">
          <Icon icon={LockIcon} size={28}/>
          <div><strong>{text.pendingTitle}</strong><p>{text.pendingDescription}</p></div>
          <Button disabled={busy} onClick={onLock}><Icon icon={LockIcon} size={15}/>{text.lock}</Button>
        </CardContent>
      </Card>
    </div>
  }

  const manifest = mode === 'locked'
    ? <div className="qq-output-manifest">
        <div className="qq-manifest-heading"><span className="qq-manifest-icon"><Icon icon={ShieldCheckIcon} size={18}/></span><div><strong>{text.lockedTitle}</strong><p>{text.lockedDescription}</p></div><Badge>{text.lockedBadge}</Badge></div>
        <div className="qq-manifest-grid">
          <ManifestValue label={text.quotationNo} value={data.model.quotationNo}/>
          <ManifestValue label={text.revision} value={`R${data.model.revisionNo}`}/>
          <ManifestValue label={text.costingRevision} value={data.costingRevisionId || '—'} mono/>
          <ManifestValue label={text.total} value={formatMoney(data.model.summary.total, data.model.currency, locale)}/>
          <ManifestValue label={text.lockedAt} value={formatDateTime(data.lockedAt, locale)}/>
        </div>
        <Button size="sm" disabled={busy} onClick={() => void onDownload()}><Icon icon={Download01Icon} size={15}/>{text.download}</Button>
      </div>
    : <div className="qq-version-manifest">
        <div className="qq-manifest-heading"><span className="qq-manifest-icon"><Icon icon={LockIcon} size={18}/></span><div><strong>{text.versionTitle}</strong><p>{text.versionDescription}</p></div><Badge variant="secondary">{text.versionBadge}</Badge></div>
        <Button size="sm" disabled={busy || locked} onClick={onLock}><Icon icon={LockIcon} size={15}/>{text.lock}</Button>
      </div>

  return <div className="qq-quotation-stage" data-mode={mode}>
    {manifest}
    {mode === 'locked' && <div className="qq-workbook-caption">{text.preview}</div>}
    <div className="qq-quotation-workbook-shell"><QuickQuotationWorkbook model={data.model} locale={locale}/></div>
  </div>
}

function ManifestValue({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): React.ReactElement {
  return <div className="qq-manifest-value"><span>{label}</span><strong className={mono ? 'qq-mono' : undefined} title={value}>{value}</strong></div>
}

function formatMoney(value: number, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 6 }).format(value)
}

function formatDateTime(value: string | undefined, locale: Locale): string {
  return value ? formatRemoteDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}

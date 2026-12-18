import { h } from '../vendor'
import * as fmt from '../common/formatters'
import type { ReactNode } from 'react'

const { valueOrDash } = fmt

type Translator = (key: string, values?: unknown) => string

interface TechnicalNoticeCandidate {
  materialMasterId?: string
  materialNo?: string
  materialName?: string
  score?: number
}

interface TechnicalNoticeLine {
  id?: string
  lineNo?: string | number
  operationType?: string
  reviewStatus?: string
  matchStatus?: string
  bomSection?: string
  componentContext?: string
  evidenceText?: string
  reviewSuggestion?: string
  matchCandidates?: TechnicalNoticeCandidate[]
}

interface TechnicalNoticeLineDraft {
  [key: string]: string | undefined
  matchedMaterialMasterId?: string
}

interface TechnicalNoticeMatchSummaryProps {
  line?: TechnicalNoticeLine
  selectedCandidate?: TechnicalNoticeCandidate
  t: Translator
  onOpen?: (line: TechnicalNoticeLine) => void
  onOpenMaterialMerge?: (line: TechnicalNoticeLine, candidate?: TechnicalNoticeCandidate) => void
}

interface TechnicalNoticeInlineLineCardProps {
  line?: TechnicalNoticeLine
  draft?: TechnicalNoticeLineDraft
  busy?: string
  t: Translator
  updateDraft?: (lineId: string | undefined, key: string, value: string) => void
  submitReview?: (line: TechnicalNoticeLine, status: string) => void
  onOpenMatchDetail?: (line: TechnicalNoticeLine) => void
  onOpenMaterialMerge?: (line: TechnicalNoticeLine, candidate?: TechnicalNoticeCandidate) => void
}

export function TechnicalNoticeInlineLineCard(props: TechnicalNoticeInlineLineCardProps) {
  const line = props.line || {}
  const draft = props.draft || {}
  const t = props.t
  const candidates = Array.isArray(line.matchCandidates) ? line.matchCandidates : []
  const operationType = line.operationType || 'replace'
  const selectedCandidate =
    candidates.find((item) => item.materialMasterId === draft.matchedMaterialMasterId) || candidates[0]

  function input(key: string, className?: string) {
    return (
      <input
        className={['xui-input bom-technical-notice-inline-input', className].filter(Boolean).join(' ')}
        value={draft[key] || ''}
        onChange={(event) => props.updateDraft && props.updateDraft(line.id, key, event.target.value)}
      />
    )
  }

  function materialField(label: string, numberKey: string, nameKey: string, extraContent: ReactNode = null) {
    return (
      <div className="bom-technical-notice-inline-field bom-technical-notice-inline-material-field">
        <div className="bom-field-label">{label}</div>
        <div className="bom-technical-notice-inline-input-row">
          {input(numberKey, 'bom-code-input')}
          {input(nameKey)}
        </div>
        {extraContent || null}
      </div>
    )
  }

  return (
    <div
      className={
        line.reviewStatus === 'rejected'
          ? 'bom-technical-notice-inline-card bom-row-rejected'
          : 'bom-technical-notice-inline-card'
      }
    >
      <div className="bom-technical-notice-inline-card-head">
        <div className="bom-technical-notice-inline-card-meta">
          <span className={`bom-operation bom-operation-${operationType}`}>
            {t(`technicalNoticeOperation_${operationType}`)}
          </span>
          <span className="bom-chip bom-chip-muted">{`${t('lineNo')} ${valueOrDash(line.lineNo)}`}</span>
          <span className={matchStatusClass(line.matchStatus)}>
            {t(`matchStatus_${line.matchStatus || 'unmatched'}`)}
          </span>
          <span className={reviewStatusClass(line.reviewStatus)}>
            {t(`technicalNoticeReview_${line.reviewStatus || 'pending'}`)}
          </span>
        </div>
        {line.componentContext || line.bomSection ? (
          <div className="bom-muted bom-technical-notice-inline-context">
            {[line.bomSection, line.componentContext].filter(Boolean).join(' / ')}
          </div>
        ) : null}
      </div>
      <div className="bom-technical-notice-inline-grid">
        {operationType !== 'add'
          ? materialField(t('originalMaterial'), 'finalOriginalMaterialNo', 'finalOriginalMaterialName')
          : null}
        {operationType !== 'delete'
          ? materialField(
              t('targetMaterial'),
              'finalTargetMaterialNo',
              'finalTargetMaterialName',
              <TechnicalNoticeMatchSummary
                line={line}
                selectedCandidate={selectedCandidate}
                t={t}
                onOpen={props.onOpenMatchDetail}
                onOpenMaterialMerge={props.onOpenMaterialMerge}
              />
            )
          : null}
        <div className="bom-technical-notice-inline-field bom-technical-notice-inline-field-compact">
          <div className="bom-field-label">{t('quantity')}</div>
          <div className="bom-technical-notice-inline-input-row bom-technical-notice-inline-quantity-row">
            {input('finalQuantity')}
            {input('finalUnit')}
          </div>
        </div>
      </div>
      <div className="bom-technical-notice-inline-footer">
        <div className="bom-technical-notice-inline-field bom-technical-notice-inline-field-wide">
          <div className="bom-field-label">{t('evidence')}</div>
          <div className="bom-technical-notice-evidence" title={line.evidenceText || ''}>
            {valueOrDash(line.evidenceText)}
          </div>
          {line.reviewSuggestion ? <div className="bom-muted">{line.reviewSuggestion}</div> : null}
        </div>
        <div className="bom-row-actions bom-technical-notice-row-actions bom-technical-notice-inline-actions">
          <button
            className="xui-button"
            onClick={() => props.submitReview && props.submitReview(line, 'confirmed')}
            disabled={Boolean(props.busy)}
          >
            {t('confirm')}
          </button>
          <button
            className="xui-button"
            onClick={() => props.submitReview && props.submitReview(line, 'modified')}
            disabled={Boolean(props.busy)}
          >
            {t('saveEdit')}
          </button>
          <button
            className="xui-button"
            onClick={() => props.submitReview && props.submitReview(line, 'rejected')}
            disabled={Boolean(props.busy)}
          >
            {t('rejectMatch')}
          </button>
        </div>
      </div>
    </div>
  )
}

export function TechnicalNoticeMatchSummary(props: TechnicalNoticeMatchSummaryProps) {
  const t = props.t
  const line = props.line || {}
  const candidate = props.selectedCandidate
  const count = Array.isArray(line.matchCandidates) ? line.matchCandidates.length : 0

  return (
    <div className="bom-technical-notice-match-summary">
      <div className="bom-muted">{t(`matchStatus_${line.matchStatus || 'unmatched'}`)}</div>
      <div className="bom-technical-notice-match-summary-main">
        {candidate
          ? `${candidate.materialNo || '-'} / ${candidate.materialName || '-'} / ${Math.round((candidate.score || 0) * 100)}%`
          : '-'}
      </div>
      <div className="bom-row-actions bom-technical-notice-row-actions">
        <span className="bom-chip bom-chip-muted">{`Top ${count}`}</span>
        {count ? (
          <button
            type="button"
            className="xui-button"
            onClick={() => props.onOpenMaterialMerge && props.onOpenMaterialMerge(line, candidate)}
          >
            {t('selectMaterialCandidate')}
          </button>
        ) : null}
        <button type="button" className="xui-button" onClick={() => props.onOpen && props.onOpen(line)}>
          {t('viewMatchDetail')}
        </button>
      </div>
    </div>
  )
}

export function matchStatusClass(status?: string) {
  if (status === 'matched') return 'bom-chip'
  if (status === 'ambiguous') return 'bom-chip bom-chip-warning'
  if (status === 'not_required') return 'bom-chip bom-chip-muted'
  return 'bom-chip bom-chip-danger'
}

export function reviewStatusClass(status?: string) {
  if (status === 'confirmed') return 'bom-chip'
  if (status === 'modified') return 'bom-chip bom-chip-warning'
  if (status === 'rejected') return 'bom-chip bom-chip-danger'
  return 'bom-chip bom-chip-muted'
}

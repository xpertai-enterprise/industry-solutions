import { h } from '../vendor'
import * as fmt from '../common/formatters'
import { TechnicalNoticeMatchSummary, matchStatusClass, reviewStatusClass } from './technical-notice-line-card'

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
  bomSection?: string
  componentContext?: string
  matchStatus?: string
  reviewStatus?: string
  evidenceText?: string
  reviewSuggestion?: string
  matchCandidates?: TechnicalNoticeCandidate[]
}

interface TechnicalNoticeLineDraft {
  [key: string]: string | undefined
  matchedMaterialMasterId?: string
}

interface TechnicalNoticeLineRowProps {
  line?: TechnicalNoticeLine
  draft?: TechnicalNoticeLineDraft
  busy?: string
  t: Translator
  updateDraft?: (lineId: string | undefined, key: string, value: string) => void
  submitReview?: (line: TechnicalNoticeLine, status: string) => void
  onOpenMatchDetail?: (line: TechnicalNoticeLine) => void
  onOpenMaterialMerge?: (line: TechnicalNoticeLine, candidate?: TechnicalNoticeCandidate) => void
}

export function TechnicalNoticeLineRow(props: TechnicalNoticeLineRowProps) {
  const line = props.line || {}
  const draft = props.draft || {}
  const t = props.t
  const candidates = Array.isArray(line.matchCandidates) ? line.matchCandidates : []
  const selectedCandidate = candidates.find((item) => item.materialMasterId === draft.matchedMaterialMasterId) || candidates[0]

  function input(key: string, className?: string) {
    return (
      <input
        className={['xui-input bom-technical-notice-inline-input', className].filter(Boolean).join(' ')}
        value={draft[key] || ''}
        onChange={(event) => props.updateDraft && props.updateDraft(line.id, key, event.target.value)}
      />
    )
  }

  return (
    <tr className={line.reviewStatus === 'rejected' ? 'bom-row-rejected' : ''}>
      <td>{valueOrDash(line.lineNo)}</td>
      <td>
        <span className={`bom-operation bom-operation-${line.operationType || 'replace'}`}>
          {t(`technicalNoticeOperation_${line.operationType || 'replace'}`)}
        </span>
      </td>
      <td>
        <div>{valueOrDash(line.bomSection)}</div>
        <div className="bom-muted">{valueOrDash(line.componentContext)}</div>
      </td>
      <td>
        {input('finalOriginalMaterialNo', 'bom-code-input')}
        {input('finalOriginalMaterialName')}
      </td>
      <td>
        {input('finalTargetMaterialNo', 'bom-code-input')}
        {input('finalTargetMaterialName')}
        <TechnicalNoticeMatchSummary
          line={line}
          selectedCandidate={selectedCandidate}
          t={t}
          onOpen={props.onOpenMatchDetail}
          onOpenMaterialMerge={props.onOpenMaterialMerge}
        />
      </td>
      <td>
        {input('finalQuantity')}
        {input('finalUnit')}
      </td>
      <td>
        <span className={matchStatusClass(line.matchStatus)}>{t(`matchStatus_${line.matchStatus || 'unmatched'}`)}</span>
      </td>
      <td>
        <span className={reviewStatusClass(line.reviewStatus)}>
          {t(`technicalNoticeReview_${line.reviewStatus || 'pending'}`)}
        </span>
      </td>
      <td>
        <div className="bom-technical-notice-evidence" title={line.evidenceText || ''}>
          {valueOrDash(line.evidenceText)}
        </div>
        {line.reviewSuggestion ? <div className="bom-muted">{line.reviewSuggestion}</div> : null}
      </td>
      <td>
        <div className="bom-row-actions bom-technical-notice-row-actions">
          <button className="xui-button" onClick={() => props.submitReview && props.submitReview(line, 'confirmed')} disabled={Boolean(props.busy)}>
            {t('confirm')}
          </button>
          <button className="xui-button" onClick={() => props.submitReview && props.submitReview(line, 'modified')} disabled={Boolean(props.busy)}>
            {t('saveEdit')}
          </button>
          <button className="xui-button" onClick={() => props.submitReview && props.submitReview(line, 'rejected')} disabled={Boolean(props.busy)}>
            {t('rejectMatch')}
          </button>
        </div>
      </td>
    </tr>
  )
}

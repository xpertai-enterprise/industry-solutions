import { React, h } from '../vendor'
import * as fmt from '../common/formatters'

const { field, valueOrDash } = fmt

type Translator = (key: string, values?: unknown) => string

interface TechnicalNoticeCandidateEvidence {
  text?: string
  bomValue?: string
}

interface TechnicalNoticeCandidate {
  candidateKey?: string
  rank?: number
  materialMasterId?: string
  materialNo?: string
  materialName?: string
  score?: number
  confidence?: number
  providers?: string[]
  reason?: string
  standardMaterialNo?: string
  standardMaterialMasterId?: string
  sourceMaterialNo?: string
  sourceMaterialMasterId?: string
  standardResolutionMethod?: string
  evidence?: TechnicalNoticeCandidateEvidence[]
}

interface TechnicalNoticeTraceProviderDocument {
  title?: string
  itemNumber?: string
  score?: number
}

interface TechnicalNoticeTraceProvider {
  provider?: string
  query?: string
  candidateCount?: number
  documents?: TechnicalNoticeTraceProviderDocument[]
}

interface TechnicalNoticeTraceMerge {
  candidateKey?: string
  reason?: string
}

interface TechnicalNoticeMatchTrace {
  retrievalProvider?: string
  recallProviders?: string[]
  knowledgebaseIds?: string[]
  topK?: number
  scoreThreshold?: number
  providers?: TechnicalNoticeTraceProvider[]
  merges?: TechnicalNoticeTraceMerge[]
  warnings?: string[]
}

interface TechnicalNoticeMatchDetail {
  lineId?: string
  matchCandidates?: TechnicalNoticeCandidate[]
  matchTrace?: TechnicalNoticeMatchTrace
}

interface TechnicalNoticeMatchDetailDrawerProps {
  detail?: TechnicalNoticeMatchDetail
  busy?: boolean
  t: Translator
  onClose?: () => void
  onSelectCandidate?: (lineId: string | undefined, candidate: TechnicalNoticeCandidate) => void
  onOpenMaterialMerge?: (
    line: { id?: string; matchCandidates?: TechnicalNoticeCandidate[] },
    candidate?: TechnicalNoticeCandidate
  ) => void
}

export function TechnicalNoticeMatchDetailDrawer(props: TechnicalNoticeMatchDetailDrawerProps) {
  const t = props.t
  const detail = props.detail || {}
  const candidates = detail.matchCandidates || []
  const trace = detail.matchTrace || {}
  const [activeTab, setActiveTab] = React.useState('candidates')

  React.useEffect(() => {
    setActiveTab('candidates')
  }, [detail.lineId])

  return (
    <div className="bom-detail-overlay">
      <div className="bom-detail-backdrop" onClick={() => props.onClose && props.onClose()} />
      <aside className="bom-detail-drawer bom-technical-notice-match-drawer" onClick={(event) => event.stopPropagation()}>
        <div className="bom-detail-drawer-header">
          <strong>{t('viewMatchDetail')}</strong>
          <button type="button" className="xui-button" onClick={() => props.onClose && props.onClose()}>
            {t('close')}
          </button>
        </div>
        <div className="bom-detail-body bom-technical-notice-match-body">
          {props.busy ? (
            <div className="xui-notice">{t('loadingData')}</div>
          ) : (
            <>
              <div className="bom-detail-tabs" role="tablist">
                <button
                  type="button"
                  className={activeTab === 'candidates' ? 'bom-detail-tab active' : 'bom-detail-tab'}
                  onClick={() => setActiveTab('candidates')}
                >
                  {t('candidateMaterials')}
                </button>
                <button
                  type="button"
                  className={activeTab === 'trace' ? 'bom-detail-tab active' : 'bom-detail-tab'}
                  onClick={() => setActiveTab('trace')}
                >
                  {t('matchLog')}
                </button>
              </div>
              {activeTab === 'candidates' ? (
                <CandidateMaterialList
                  candidates={candidates}
                  detail={detail}
                  t={t}
                  onSelectCandidate={props.onSelectCandidate}
                  onOpenMaterialMerge={props.onOpenMaterialMerge}
                />
              ) : (
                <MatchTracePanel trace={trace} t={t} />
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}

interface CandidateMaterialListProps {
  candidates: TechnicalNoticeCandidate[]
  detail: TechnicalNoticeMatchDetail
  t: Translator
  onSelectCandidate?: (lineId: string | undefined, candidate: TechnicalNoticeCandidate) => void
  onOpenMaterialMerge?: (
    line: { id?: string; matchCandidates?: TechnicalNoticeCandidate[] },
    candidate?: TechnicalNoticeCandidate
  ) => void
}

function CandidateMaterialList(props: CandidateMaterialListProps) {
  const t = props.t

  return (
    <div className="bom-stack">
      {props.candidates.map((candidate, index) => (
        <section key={candidate.candidateKey || `${candidate.materialMasterId || candidate.materialNo || 'candidate'}:${index}`} className="bom-card">
          <div className="bom-card-title bom-card-title-actions">
            <span>{`#${candidate.rank} ${candidate.materialNo || '-'}`}</span>
            <button
              type="button"
              className="xui-button"
              onClick={() => props.onSelectCandidate && props.onSelectCandidate(props.detail.lineId, candidate)}
            >
              {t('confirm')}
            </button>
            <button
              type="button"
              className="xui-button"
              onClick={() =>
                props.onOpenMaterialMerge &&
                props.onOpenMaterialMerge(
                  {
                    id: props.detail.lineId,
                    matchCandidates: props.candidates
                  },
                  candidate
                )
              }
            >
              {t('selectAndMergeMaterial')}
            </button>
          </div>
          <div className="bom-muted">{candidate.materialName || '-'}</div>
          <div className="bom-muted">{candidate.reason || '-'}</div>
          <div className="bom-score-grid">
            {field(t('similarity'), `${Math.round((candidate.score || 0) * 100)}%`)}
            {field(t('matchConfidence'), `${Math.round((candidate.confidence || 0) * 100)}%`)}
            {field(t('retrievalProvider'), valueOrDash((candidate.providers || []).join(', ')))}
            {field(t('standardMaterial'), valueOrDash(candidate.standardMaterialNo || candidate.standardMaterialMasterId))}
            {field(t('sourceMaterial'), valueOrDash(candidate.sourceMaterialNo || candidate.sourceMaterialMasterId))}
            {field(t('standardResolution'), valueOrDash(candidate.standardResolutionMethod))}
          </div>
          {candidate.evidence && candidate.evidence.length ? (
            <div className="bom-stack">
              {candidate.evidence.map((item, evidenceIndex) => (
                <div key={`${candidate.candidateKey || 'candidate'}:${evidenceIndex}`} className="bom-muted">
                  {item.text || item.bomValue || '-'}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  )
}

interface MatchTracePanelProps {
  trace: TechnicalNoticeMatchTrace
  t: Translator
}

function MatchTracePanel(props: MatchTracePanelProps) {
  const { trace, t } = props

  return (
    <div className="bom-stack">
      <section className="bom-card">
        <div className="bom-card-title">{t('traceOverview')}</div>
        <div className="bom-score-grid">
          {field(t('retrievalProvider'), valueOrDash(trace.retrievalProvider))}
          {field(t('traceProviders'), valueOrDash((trace.recallProviders || []).join(', ')))}
          {field(t('knowledgebaseId'), valueOrDash((trace.knowledgebaseIds || []).join(', ')))}
          {field(t('topK'), valueOrDash(trace.topK))}
          {field(t('scoreThreshold'), valueOrDash(trace.scoreThreshold))}
        </div>
      </section>
      <section className="bom-card">
        <div className="bom-card-title">{t('traceDocuments')}</div>
        <div className="bom-stack">
          {(trace.providers || []).map((provider, providerIndex) => (
            <div key={`${provider.provider || 'provider'}:${providerIndex}`} className="bom-muted">
              {`${provider.provider || '-'} / ${provider.query || '-'} / ${provider.candidateCount || 0}`}
              {provider.documents && provider.documents.length ? (
                <div className="bom-stack">
                  {provider.documents.map((doc, docIndex) => (
                    <div key={`${providerIndex}:${docIndex}`}>
                      {`${doc.title || doc.itemNumber || '-'} / ${Math.round((doc.score || 0) * 100)}%`}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </section>
      {trace.merges && trace.merges.length ? (
        <section className="bom-card">
          <div className="bom-card-title">{t('traceMerges')}</div>
          <div className="bom-stack">
            {trace.merges.map((merge, index) => (
              <div key={`${merge.candidateKey || 'merge'}:${index}`} className="bom-muted">
                {merge.reason || '-'}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {trace.warnings && trace.warnings.length ? (
        <section className="bom-card">
          <div className="bom-card-title">{t('traceWarnings')}</div>
          <div className="bom-stack">
            {trace.warnings.map((warning, index) => (
              <div key={`warning:${index}`} className="bom-muted">
                {warning}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

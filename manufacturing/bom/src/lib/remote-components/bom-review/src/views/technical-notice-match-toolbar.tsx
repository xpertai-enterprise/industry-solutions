import { h } from '../vendor'

type Translator = (key: string, values?: unknown) => string

interface KnowledgebaseOption {
  id?: string
  name?: string
}

interface TechnicalNoticeMatchDraft {
  retrievalProvider?: string
  knowledgebaseId?: string
  topK?: string
  scoreThreshold?: string
}

interface TechnicalNoticeMatchToolbarProps {
  notice?: {
    id?: string
  }
  data?: {
    meta?: {
      knowledgebaseOptions?: KnowledgebaseOption[]
    }
  }
  draft?: TechnicalNoticeMatchDraft
  busy?: string
  t: Translator
  onUpdateDraft?: (noticeId: string, key: string, value: string) => void
  onMatchMaterials?: (notice: { id?: string }) => void
}

export function TechnicalNoticeMatchToolbar(props: TechnicalNoticeMatchToolbarProps) {
  const t = props.t
  const notice = props.notice || {}
  const draft = props.draft || {}
  const knowledgebaseOptions = props.data?.meta?.knowledgebaseOptions || []
  const retrievalProvider = draft.retrievalProvider || 'dual'
  const usesKnowledgebase =
    retrievalProvider === 'knowledgebase' || retrievalProvider === 'dual' || retrievalProvider === 'multi'

  function updateDraft(key: string, value: string) {
    if (!notice.id) return
    props.onUpdateDraft && props.onUpdateDraft(notice.id, key, value)
  }

  return (
    <div className="bom-technical-notice-match-toolbar">
      <select
        className="xui-input bom-technical-notice-match-select"
        value={retrievalProvider}
        onChange={(event) => updateDraft('retrievalProvider', event.target.value)}
      >
        <option value="internal">{t('retrievalInternal')}</option>
        <option value="knowledgebase">{t('retrievalKnowledgebase')}</option>
        <option value="dual">{t('retrievalDual')}</option>
        <option value="multi">{t('retrievalMulti')}</option>
      </select>
      {usesKnowledgebase ? (
        <select
          className="xui-input bom-technical-notice-match-select"
          value={draft.knowledgebaseId || ''}
          onChange={(event) => updateDraft('knowledgebaseId', event.target.value)}
        >
          <option value="">{knowledgebaseOptions.length ? t('selectKnowledgebase') : t('noKnowledgebases')}</option>
          {knowledgebaseOptions.map((option) => (
            <option key={option.id || ''} value={option.id || ''}>
              {option.name || option.id}
            </option>
          ))}
        </select>
      ) : null}
      <input
        className="xui-input bom-technical-notice-match-input"
        value={draft.topK || '5'}
        onChange={(event) => updateDraft('topK', event.target.value)}
        placeholder={t('topK')}
      />
      <input
        className="xui-input bom-technical-notice-match-input"
        value={draft.scoreThreshold || ''}
        onChange={(event) => updateDraft('scoreThreshold', event.target.value)}
        placeholder={t('scoreThreshold')}
      />
      <button
        className="xui-button bom-maintenance-action-button"
        onClick={() => props.onMatchMaterials && props.onMatchMaterials(notice)}
        disabled={!notice.id || Boolean(props.busy)}
      >
        {props.busy === 'match_technical_notice_materials' ? t('matching') : t('matchMaterials')}
      </button>
    </div>
  )
}

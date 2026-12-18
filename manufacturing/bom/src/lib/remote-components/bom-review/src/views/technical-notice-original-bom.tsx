import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
import { TechnicalNoticeMatchToolbar } from './technical-notice-match-toolbar'
import type { ReactNode } from 'react'

const { field, valueOrDash, formatDateTime } = fmt

type Translator = (key: string, values?: unknown) => string

interface BomTreeRow {
  itemNumber?: string
  name?: string
  version?: string
  sourceFileName?: string
  worksheetName?: string
  importedAt?: string
}

interface KnowledgebaseOption {
  id?: string
  name?: string
}

interface TechnicalNoticeData {
  meta?: {
    knowledgebaseOptions?: KnowledgebaseOption[]
  }
}

interface TechnicalNoticeMatchDraft {
  retrievalProvider?: string
  knowledgebaseId?: string
  topK?: string
  scoreThreshold?: string
}

interface TechnicalNotice {
  id?: string
}

interface OperationCounts {
  all?: number
  replace?: number
  delete?: number
  add?: number
}

interface TechnicalNoticeOriginalBomProps {
  notice?: TechnicalNotice
  data?: TechnicalNoticeData
  root?: BomTreeRow
  rowCount?: number
  changeLineCount?: number
  originalBomRecord?: string
  operationCounts?: OperationCounts
  operationFilter?: string
  matchDraft?: TechnicalNoticeMatchDraft
  busy?: string
  t: Translator
  setOperationFilter?: (filter: string) => void
  onUpdateMatchDraft?: (noticeId: string, key: string, value: string) => void
  onFindOriginalBom?: (notice: TechnicalNotice) => void
  onMatchMaterials?: (notice: TechnicalNotice) => void
  renderTreeTable?: () => ReactNode
}

export function TechnicalNoticeOriginalBom(props: TechnicalNoticeOriginalBomProps) {
  const t = props.t
  const notice = props.notice || {}
  const root = props.root || {}
  const operationCounts = props.operationCounts || {}
  const operationFilters = [
    { key: '', label: t('technicalNoticeOperationFilter_all'), count: operationCounts.all || 0 },
    { key: 'replace', label: t('technicalNoticeOperationFilter_replace'), count: operationCounts.replace || 0 },
    { key: 'delete', label: t('technicalNoticeOperationFilter_delete'), count: operationCounts.delete || 0 },
    { key: 'add', label: t('technicalNoticeOperationFilter_add'), count: operationCounts.add || 0 }
  ]
  const [showOriginalBomInfo, setShowOriginalBomInfo] = React.useState(false)
  const aiFindBusyKey = `prepare_technical_notice_original_bom_ai_chat_message:${notice.id}`

  return (
    <section className="bom-card">
      <div className="bom-card-title bom-card-title-actions bom-technical-notice-original-bom-header">
        <div className="bom-technical-notice-original-bom-title">{t('originalBom')}</div>
        <div className="bom-row-actions bom-technical-notice-row-actions bom-technical-notice-original-bom-actions">
          <button
            type="button"
            className="xui-button bom-technical-notice-info-button"
            onClick={() => setShowOriginalBomInfo((value) => !value)}
            aria-expanded={showOriginalBomInfo}
          >
            {t('originalBomInfo')}
          </button>
          <TechnicalNoticeMatchToolbar
            notice={notice}
            data={props.data}
            draft={props.matchDraft}
            busy={props.busy}
            t={t}
            onUpdateDraft={props.onUpdateMatchDraft}
            onMatchMaterials={props.onMatchMaterials}
          />
          <button
            type="button"
            className="xui-button bom-ai-review"
            onClick={() => props.onFindOriginalBom && props.onFindOriginalBom(notice)}
            disabled={!notice.id || props.busy === aiFindBusyKey}
          >
            {props.busy === aiFindBusyKey ? t('aiFindingOriginalBom') : t('aiFindOriginalBom')}
          </button>
        </div>
        <div
          className="bom-detail-tabs bom-technical-notice-filter-tabs"
          role="tablist"
          aria-label={t('operationType')}
        >
          {operationFilters.map((filter) => (
            <button
              key={filter.key || 'all'}
              type="button"
              className={
                (props.operationFilter || '') === filter.key
                  ? 'bom-detail-tab bom-technical-notice-filter-tab active'
                  : 'bom-detail-tab bom-technical-notice-filter-tab'
              }
              role="tab"
              aria-selected={(props.operationFilter || '') === filter.key}
              onClick={() => props.setOperationFilter && props.setOperationFilter(filter.key)}
            >
              {filter.label}
              <span className="bom-detail-tab-count">{filter.count}</span>
            </button>
          ))}
        </div>
      </div>
      {showOriginalBomInfo ? (
        <div className="bom-technical-notice-original-bom-info-panel">
          <div className="bom-technical-notice-original-bom-info-head">
            <strong>{t('originalBomInfo')}</strong>
            <button type="button" className="xui-button" onClick={() => setShowOriginalBomInfo(false)}>
              {t('close')}
            </button>
          </div>
          <div className="bom-score-grid bom-technical-notice-overview-grid">
            {field(t('originalBomRecord'), valueOrDash(props.originalBomRecord))}
            {field(t('itemNumber'), valueOrDash(root.itemNumber))}
            {field(t('name'), valueOrDash(root.name))}
            {field(t('version'), valueOrDash(root.version))}
            {field(t('sourceFileName'), valueOrDash(root.sourceFileName))}
            {field(t('worksheetName'), valueOrDash(root.worksheetName))}
            {field(t('importedAt'), formatDateTime(root.importedAt))}
            {field(t('rowNumber'), props.rowCount || 0)}
            {field(t('technicalNoticeChangeLines'), props.changeLineCount || 0)}
          </div>
        </div>
      ) : null}
      {props.renderTreeTable ? props.renderTreeTable() : null}
    </section>
  )
}

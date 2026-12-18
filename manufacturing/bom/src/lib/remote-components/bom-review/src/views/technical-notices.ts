import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
import {
  EMPTY_MATERIAL_MERGE_DRAFT,
  MaterialMasterMergeDialog,
  createMaterialMergeDraft,
  materialMergePayloadFromDraft
} from '../lib/material-master-merge-dialog'
import { TechnicalNoticeMatchToolbar } from './technical-notice-match-toolbar'
import { TechnicalNoticeOriginalBom } from './technical-notice-original-bom'
import { OriginalBomTreeTable } from './technical-notice-original-bom-table'
import { TechnicalNoticeInlineLineCard } from './technical-notice-line-card'
import { TechnicalNoticeLineRow } from './technical-notice-line-row'
import { TechnicalNoticeMatchDetailDrawer } from './technical-notice-match-detail-drawer'
const { field, valueOrDash, formatDateTime, formatConfidence, flattenMaterialTree } = fmt
const TECHNICAL_NOTICE_LINE_SEARCH_DEBOUNCE_MS = 300

export function TechnicalNoticeView(props) {
  const t = props.t
  const data = props.data || {}
  const meta = data.meta || {}
  const notices = meta.notices || []
  const openTabs = props.openTabs || []
  const activeNoticeId = props.activeNoticeId || ''
  const tabDataById = props.tabDataById || {}
  const activeData = activeNoticeId ? tabDataById[activeNoticeId] || {} : {}
  const activeMeta = activeData.meta || {}
  const activeMatchDraft = (props.matchDrafts && props.matchDrafts[activeNoticeId]) || {}
  const activeNotice =
    activeMeta.selectedNotice ||
    openTabs.find((notice) => notice.id === activeNoticeId) ||
    {}
  const lines = activeData.items || []
  const originalBomTree = activeMeta.originalBomTree || []
  const summary = activeData.summary || {}
  const stats = summary.stats || {}
  const [drafts, setDrafts] = React.useState({})
  const [sectionTabs, setSectionTabs] = React.useState({})
  const [originalBomFilters, setOriginalBomFilters] = React.useState({})
  const [lineSearchQueries, setLineSearchQueries] = React.useState({})
  const [debouncedLineSearchQueries, setDebouncedLineSearchQueries] = React.useState({})
  const lineSearchDebounceTimersRef = React.useRef({})
  const [materialMergeDialog, setMaterialMergeDialog] = React.useState(null)
  const activeSection = sectionTabs[activeNoticeId] || 'basic'
  const activeOriginalBomFilter = originalBomFilters[activeNoticeId] || ''
  const activeLineSearchQuery = lineSearchQueries[activeNoticeId] || ''
  const activeLineSearchFilterQuery = debouncedLineSearchQueries[activeNoticeId] || ''
  const lineDraftFingerprint = lines
    .map((line) =>
      [
        line.id,
        line.originalMaterialNo,
        line.originalMaterialName,
        line.targetMaterialNo,
        line.targetMaterialName,
        line.quantity,
        line.unit,
        line.finalOriginalMaterialNo,
        line.finalOriginalMaterialName,
        line.finalTargetMaterialNo,
        line.finalTargetMaterialName,
        line.finalQuantity,
        line.finalUnit,
        line.matchedMaterialMasterId,
        line.reviewComment,
        line.reviewStatus
      ].join('|')
    )
    .join('||')

  React.useEffect(() => {
    const nextDrafts = {}
    lines.forEach((line) => {
      if (!line.id) return
      nextDrafts[line.id] = {
        finalOriginalMaterialNo: line.finalOriginalMaterialNo || line.originalMaterialNo || '',
        finalOriginalMaterialName: line.finalOriginalMaterialName || line.originalMaterialName || '',
        finalTargetMaterialNo: line.finalTargetMaterialNo || line.targetMaterialNo || '',
        finalTargetMaterialName: line.finalTargetMaterialName || line.targetMaterialName || '',
        finalQuantity: line.finalQuantity || line.quantity || '',
        finalUnit: line.finalUnit || line.unit || '',
        matchedMaterialMasterId: line.matchedMaterialMasterId || '',
        reviewComment: line.reviewComment || ''
      }
    })
    setDrafts(nextDrafts)
  }, [activeNoticeId, lineDraftFingerprint])

  React.useEffect(
    () => () => {
      Object.keys(lineSearchDebounceTimersRef.current).forEach((key) => {
        clearTimeout(lineSearchDebounceTimersRef.current[key])
      })
      lineSearchDebounceTimersRef.current = {}
    },
    []
  )

  function updateDraft(lineId, key, value) {
    setDrafts((current) =>
      Object.assign({}, current, {
        [lineId]: Object.assign({}, current[lineId] || {}, { [key]: value })
      })
    )
  }

  function submitReview(line, status) {
    const draft = drafts[line.id] || {}
    props.onReviewLine &&
      props.onReviewLine(
        Object.assign(
          {
            lineId: line.id,
            noticeId: activeNoticeId,
            reviewStatus: status
          },
          draft
        )
      )
  }

  function setNoticeSection(section) {
    if (!activeNoticeId) return
    setSectionTabs((current) =>
      Object.assign({}, current, {
        [activeNoticeId]: section
      })
    )
  }

  function setOriginalBomFilter(value) {
    if (!activeNoticeId) return
    setOriginalBomFilters((current) =>
      Object.assign({}, current, {
        [activeNoticeId]: value
      })
    )
  }

  function setLineSearchQuery(value) {
    const noticeId = activeNoticeId
    if (!noticeId) return
    setLineSearchQueries((current) =>
      Object.assign({}, current, {
        [noticeId]: value
      })
    )
    if (lineSearchDebounceTimersRef.current[noticeId]) {
      clearTimeout(lineSearchDebounceTimersRef.current[noticeId])
    }
    lineSearchDebounceTimersRef.current[noticeId] = setTimeout(() => {
      setDebouncedLineSearchQueries((current) =>
        Object.assign({}, current, {
          [noticeId]: value
        })
      )
      delete lineSearchDebounceTimersRef.current[noticeId]
    }, TECHNICAL_NOTICE_LINE_SEARCH_DEBOUNCE_MS)
  }

  function openMaterialMergeDialog(line, selectedCandidate) {
    if (!line || !line.id) return
    const candidates = Array.isArray(line.matchCandidates) ? line.matchCandidates : []
    const candidate =
      selectedCandidate ||
      candidates.find((item) => item.materialMasterId === (drafts[line.id] || {}).matchedMaterialMasterId) ||
      candidates[0]
    setMaterialMergeDialog({
      line,
      candidates,
      draft: createMaterialMergeDraft({
        candidates,
        selectedCandidate: candidate,
        reviewComment: line.reviewSuggestion || '',
        source: {
          technicalNoticeLineId: line.id,
          candidateKey: candidate?.candidateKey
        }
      })
    })
  }

  function closeMaterialMergeDialog() {
    setMaterialMergeDialog(null)
  }

  function updateMaterialMergeDialogDraft(nextDraft) {
    setMaterialMergeDialog((current) => (current ? Object.assign({}, current, { draft: nextDraft || EMPTY_MATERIAL_MERGE_DRAFT }) : current))
  }

  async function submitMaterialMerge(event) {
    event.preventDefault()
    if (!materialMergeDialog || !materialMergeDialog.line) return
    const draft = materialMergeDialog.draft || EMPTY_MATERIAL_MERGE_DRAFT
    const payload = materialMergePayloadFromDraft(draft)
    const success =
      props.onConfirmMaterialMerge &&
      (await props.onConfirmMaterialMerge(payload, {
        source: 'technicalNotice',
        noticeId: activeNoticeId,
        lineId: materialMergeDialog.line.id
      }))
    if (success === false) {
      return
    }
    setDrafts((current) =>
      Object.assign({}, current, {
        [materialMergeDialog.line.id]: Object.assign({}, current[materialMergeDialog.line.id] || {}, {
          matchedMaterialMasterId: draft.standardMaterialMasterId || '',
          finalTargetMaterialNo: draft.standardMaterialNo || '',
          finalTargetMaterialName: draft.materialName || '',
          finalUnit: draft.unit || ''
        })
      })
    )
    setMaterialMergeDialog(null)
  }

  return h(
    'div',
    { className: 'bom-stack bom-technical-notice-workspace' },
    h(TechnicalNoticeWorkspaceTabs, {
      activeNoticeId,
      openTabs,
      onActivateNotice: props.onActivateNotice,
      onCloseNotice: props.onCloseNotice,
      t
    }),
    !activeNoticeId
      ? h(TechnicalNoticeListTable, {
          notices,
          selectedNoticeId: activeNoticeId,
          onOpenNotice: props.onOpenNotice,
          t
        })
      : h(TechnicalNoticeDetailTab, {
          data: activeData,
          notice: activeNotice,
          lines,
          originalBomTree,
          stats,
          drafts,
          updateDraft,
          submitReview,
          activeSection,
          setNoticeSection,
          t,
          busy: props.busy,
          activeOriginalBomFilter,
          setOriginalBomFilter,
          lineSearchQuery: activeLineSearchQuery,
          lineSearchFilterQuery: activeLineSearchFilterQuery,
          setLineSearchQuery,
          matchDraft: activeMatchDraft,
          onUpdateMatchDraft: props.onUpdateMatchDraft,
          onMatchMaterials: props.onMatchMaterials,
          onFindOriginalBom: props.onFindOriginalBom,
          onOpenMatchDetail: props.onOpenMatchDetail,
          onOpenMaterialMerge: openMaterialMergeDialog
        })
    ,
    props.matchDetail || props.matchDetailBusy
      ? h(TechnicalNoticeMatchDetailDrawer, {
          detail: props.matchDetail,
          busy: props.matchDetailBusy,
          t,
          onClose: props.onCloseMatchDetail,
          onSelectCandidate: props.onSelectMatchCandidate,
          onOpenMaterialMerge: openMaterialMergeDialog
        })
      : null,
    materialMergeDialog
      ? h(MaterialMasterMergeDialog, {
          draft: materialMergeDialog.draft,
          candidates: materialMergeDialog.candidates,
          busy: props.busy,
          t,
          onClose: closeMaterialMergeDialog,
          onSubmit: submitMaterialMerge,
          onChange: updateMaterialMergeDialogDraft,
          onSearchStandardMaterials: props.onSearchStandardMaterials
        })
      : null
  )
}

function TechnicalNoticeWorkspaceTabs(props) {
  const t = props.t
  const openTabs = props.openTabs || []

  return h(
    'div',
    { className: 'bom-technical-notice-tabs', role: 'tablist', 'aria-label': t('technicalNoticeTabs') },
    h(
      'button',
      {
        type: 'button',
        className: props.activeNoticeId ? 'bom-technical-notice-tab' : 'bom-technical-notice-tab active',
        role: 'tab',
        'aria-selected': !props.activeNoticeId,
        onClick: () => props.onActivateNotice && props.onActivateNotice('')
      },
      t('technicalNoticeList')
    ),
    openTabs.map((notice) =>
      h(
        'div',
        {
          key: notice.id,
          className:
            notice.id === props.activeNoticeId
              ? 'bom-technical-notice-tab bom-technical-notice-open-tab active'
              : 'bom-technical-notice-tab bom-technical-notice-open-tab',
          role: 'tab',
          'aria-selected': notice.id === props.activeNoticeId
        },
        h(
          'button',
          {
            type: 'button',
            className: 'bom-technical-notice-tab-label',
            onClick: () => props.onActivateNotice && props.onActivateNotice(notice.id),
            title: notice.workOrderNo || notice.noticeNo || notice.productModel || ''
          },
          notice.workOrderNo || notice.noticeNo || notice.productModel || '-'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'bom-technical-notice-tab-close',
            'aria-label': t('closeTechnicalNoticeTab'),
            onClick: (event) => {
              event.stopPropagation()
              props.onCloseNotice && props.onCloseNotice(notice.id)
            }
          },
          'x'
        )
      )
    )
  )
}

function TechnicalNoticeDetailTab(props) {
  const t = props.t
  const notice = props.notice || {}
  const lines = props.lines || []
  const originalBomRows = flattenMaterialTree(props.originalBomTree || [])
  const stats = props.stats || {}
  const activeSection = props.activeSection || 'basic'
  const lineSearchQuery = props.lineSearchQuery || ''
  const lineSearchFilterQuery = props.lineSearchFilterQuery || ''
  const hasLineSearchQuery = Boolean(normalizeTechnicalNoticeSearchText(lineSearchFilterQuery))
  const filteredLines = filterTechnicalNoticeLines(lines, props.drafts || {}, lineSearchFilterQuery, t)

  return h(
    'div',
    { className: 'bom-stack bom-technical-notice-detail' },
    h(
      'div',
      { className: 'bom-detail-tabs bom-technical-notice-section-tabs', role: 'tablist' },
      h(
        'button',
        {
          type: 'button',
          className: activeSection === 'basic' ? 'bom-detail-tab active' : 'bom-detail-tab',
          role: 'tab',
          'aria-selected': activeSection === 'basic',
          onClick: () => props.setNoticeSection && props.setNoticeSection('basic')
        },
        t('technicalNoticeBasicAttributes')
      ),
      h(
        'button',
        {
          type: 'button',
          className: activeSection === 'originalBom' ? 'bom-detail-tab active' : 'bom-detail-tab',
          role: 'tab',
          'aria-selected': activeSection === 'originalBom',
          onClick: () => props.setNoticeSection && props.setNoticeSection('originalBom')
        },
        t('originalBom'),
        h('span', { className: 'bom-detail-tab-count' }, originalBomRows.length)
      ),
      h(
        'button',
        {
          type: 'button',
          className: activeSection === 'lines' ? 'bom-detail-tab active' : 'bom-detail-tab',
          role: 'tab',
          'aria-selected': activeSection === 'lines',
          onClick: () => props.setNoticeSection && props.setNoticeSection('lines')
        },
        t('technicalNoticeChangeLines'),
        h('span', { className: 'bom-detail-tab-count' }, lines.length)
      )
    ),
    activeSection === 'basic'
      ? h(TechnicalNoticeBasicAttributes, { notice, stats, t })
      : activeSection === 'originalBom'
        ? h(TechnicalNoticeOriginalBom, {
            notice,
            data: props.data,
            root: (originalBomRows[0] && originalBomRows[0].row) || notice.originalBomItem || {},
            rowCount: originalBomRows.length,
            changeLineCount: lines.length,
            originalBomRecord: originalBomRecordLabel(notice),
            operationCounts: countTechnicalNoticeOperations(lines),
            t,
            busy: props.busy,
            operationFilter: props.activeOriginalBomFilter,
            setOperationFilter: props.setOriginalBomFilter,
            matchDraft: props.matchDraft,
            onUpdateMatchDraft: props.onUpdateMatchDraft,
            onFindOriginalBom: props.onFindOriginalBom,
            onMatchMaterials: props.onMatchMaterials,
            renderTreeTable: () =>
              h(OriginalBomTreeTable, {
                rows: originalBomRows,
                lineGroups: buildOriginalBomChangeGroups(
                  originalBomRows,
                  lines,
                  props.drafts || {},
                  props.activeOriginalBomFilter || ''
                ),
                t,
                operationFilter: props.activeOriginalBomFilter || '',
                renderLineCard: (line) =>
                  h(TechnicalNoticeInlineLineCard, {
                    key: line.id,
                    line,
                    draft: line.id ? props.drafts[line.id] || {} : {},
                    updateDraft: props.updateDraft,
                    submitReview: props.submitReview,
                    t,
                    busy: props.busy,
                    onOpenMatchDetail: props.onOpenMatchDetail,
                    onOpenMaterialMerge: props.onOpenMaterialMerge
                  })
              })
          })
      : h(
          'section',
          { className: 'bom-card' },
          h(
            'div',
            { className: 'bom-card-title bom-card-title-actions' },
            h('span', null, t('technicalNoticeChangeLines')),
            h(
              'div',
              { className: 'bom-technical-notice-line-tools' },
              h(TechnicalNoticeMatchToolbar, {
                notice,
                data: props.data,
                draft: props.matchDraft,
                busy: props.busy,
                t,
                onUpdateDraft: props.onUpdateMatchDraft,
                onMatchMaterials: props.onMatchMaterials
              }),
              h('input', {
                className: 'xui-input bom-technical-notice-line-search',
                value: lineSearchQuery,
                onChange: (event) => props.setLineSearchQuery && props.setLineSearchQuery(event.target.value),
                placeholder: t('technicalNoticeLineSearchPlaceholder')
              })
            )
          ),
          h(TechnicalNoticeLineTable, {
            lines: filteredLines,
            drafts: props.drafts,
            updateDraft: props.updateDraft,
            submitReview: props.submitReview,
            t,
            busy: props.busy,
            emptyText: hasLineSearchQuery ? t('technicalNoticeNoFilteredLines') : t('technicalNoticeNoLines'),
            onOpenMatchDetail: props.onOpenMatchDetail,
            onOpenMaterialMerge: props.onOpenMaterialMerge
          })
        )
  )
}

function filterTechnicalNoticeLines(lines, drafts, query, t) {
  const normalizedQuery = normalizeTechnicalNoticeSearchText(query)
  if (!normalizedQuery) return lines
  return lines.filter((line) => {
    const draft = line && line.id ? (drafts && drafts[line.id]) || {} : {}
    return normalizeTechnicalNoticeSearchText(buildTechnicalNoticeLineSearchText(line, draft, t)).includes(normalizedQuery)
  })
}

function buildTechnicalNoticeLineSearchText(line, draft, t) {
  const matchStatus = line.matchStatus || 'unmatched'
  const reviewStatus = line.reviewStatus || 'pending'
  const operationType = line.operationType || 'replace'
  const values = [
    line.lineNo,
    operationType,
    t(`technicalNoticeOperation_${operationType}`),
    line.bomSection,
    line.componentContext,
    line.originalMaterialNo,
    line.originalMaterialName,
    line.finalOriginalMaterialNo,
    line.finalOriginalMaterialName,
    draft.finalOriginalMaterialNo,
    draft.finalOriginalMaterialName,
    line.targetMaterialNo,
    line.targetMaterialName,
    line.finalTargetMaterialNo,
    line.finalTargetMaterialName,
    draft.finalTargetMaterialNo,
    draft.finalTargetMaterialName,
    line.quantity,
    line.unit,
    line.finalQuantity,
    line.finalUnit,
    draft.finalQuantity,
    draft.finalUnit,
    matchStatus,
    t(`matchStatus_${matchStatus}`),
    reviewStatus,
    t(`technicalNoticeReview_${reviewStatus}`),
    line.evidenceText,
    line.reviewSuggestion,
    line.reviewComment,
    draft.reviewComment
  ]
  const candidates = Array.isArray(line.matchCandidates) ? line.matchCandidates : []
  candidates.forEach((candidate) => {
    values.push(
      candidate.materialNo,
      candidate.materialName,
      candidate.standardMaterialNo,
      candidate.standardMaterialName,
      candidate.specification,
      candidate.category,
      candidate.reason,
      candidate.matchReason,
      candidate.recommendationReason
    )
  })
  return values.filter((value) => value !== null && value !== undefined && value !== '').join(' ')
}

function normalizeTechnicalNoticeSearchText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim()
}

function TechnicalNoticeBasicAttributes(props) {
  const t = props.t
  const notice = props.notice || {}
  const stats = props.stats || {}

  return h(
    'section',
    { className: 'bom-card' },
    h('div', { className: 'bom-card-title' }, t('technicalNoticeBasicAttributes')),
      h(
        'div',
        { className: 'bom-score-grid bom-technical-notice-overview-grid' },
        field(t('workOrderNo'), valueOrDash(notice.workOrderNo)),
        field(t('technicalNoticeNo'), valueOrDash(notice.noticeNo)),
        field(t('projectNo'), valueOrDash(notice.projectNo)),
        field(t('contractNo'), valueOrDash(notice.contractNo)),
        field(t('customerName'), valueOrDash(notice.customerName)),
        field(t('productModel'), valueOrDash(notice.productModel)),
        field(t('quantity'), valueOrDash(notice.quantity)),
        field(t('originalBom'), [notice.originalBomCode, notice.originalBomVersion].filter(Boolean).join(' / ') || '-'),
        field(t('originalBomRecord'), originalBomRecordLabel(notice)),
        field(t('parseConfidence'), formatConfidence(notice.parseConfidence)),
        field(t('status'), t(`technicalNoticeStatus_${notice.status || 'parsing'}`))
      ),
      notice.technicalRequirementsText
        ? h(
            'div',
            { className: 'bom-technical-notice-requirements' },
            h('div', { className: 'bom-muted' }, t('technicalRequirementsText')),
            h('pre', null, notice.technicalRequirementsText)
          )
        : null,
      h(
        'div',
        { className: 'bom-stats bom-technical-notice-stats' },
        h('div', { className: 'bom-stat' }, h('span', null, t('pending')), h('strong', null, stats.pending || 0)),
        h('div', { className: 'bom-stat' }, h('span', null, t('confirmed')), h('strong', null, stats.confirmed || 0)),
        h('div', { className: 'bom-stat' }, h('span', null, t('modified')), h('strong', null, stats.modified || 0)),
        h('div', { className: 'bom-stat' }, h('span', null, t('unmatched')), h('strong', null, stats.unmatched || 0)),
        h('div', { className: 'bom-stat' }, h('span', null, t('ambiguous')), h('strong', null, stats.ambiguous || 0))
      )
    )
}

function originalBomRecordLabel(notice) {
  const bom = notice.originalBomItem || {}
  const label = [bom.itemNumber, bom.version].filter(Boolean).join(' / ')
  return valueOrDash(label || notice.originalBomItemId)
}

function TechnicalNoticeListTable(props) {
  const t = props.t
  const notices = props.notices || []

  return h(
    'section',
    { className: 'bom-card' },
    h('div', { className: 'bom-card-title' }, t('technicalNoticeList')),
    h(
      'div',
      { className: 'xui-table-wrap bom-table-wrap bom-technical-notice-list-table-wrap' },
      h(
        'table',
        { className: 'xui-table bom-table bom-technical-notice-list-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, t('workOrderNo')),
            h('th', null, t('technicalNoticeNo')),
            h('th', null, t('projectNo')),
            h('th', null, t('contractNo')),
            h('th', null, t('customerName')),
            h('th', null, t('productModel')),
            h('th', null, t('originalBom')),
            h('th', null, t('parseConfidence')),
            h('th', null, t('status')),
            h('th', null, t('updatedAt'))
          )
        ),
        h(
          'tbody',
          null,
          notices.length
            ? notices.map((notice) =>
                h(
                  'tr',
                  {
                    key: notice.id || notice.noticeNo || notice.workOrderNo,
                    className:
                      notice.id === props.selectedNoticeId
                        ? 'bom-technical-notice-row bom-selected-row'
                        : 'bom-technical-notice-row',
                    tabIndex: 0,
                    onClick: () => props.onOpenNotice && props.onOpenNotice(notice),
                    onKeyDown: (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        props.onOpenNotice && props.onOpenNotice(notice)
                      }
                    }
                  },
                  h('td', null, h('span', { className: 'bom-code' }, valueOrDash(notice.workOrderNo))),
                  h('td', null, valueOrDash(notice.noticeNo)),
                  h('td', null, valueOrDash(notice.projectNo)),
                  h('td', null, valueOrDash(notice.contractNo)),
                  h('td', null, valueOrDash(notice.customerName)),
                  h('td', null, valueOrDash(notice.productModel)),
                  h('td', null, valueOrDash([notice.originalBomCode, notice.originalBomVersion].filter(Boolean).join(' / '))),
                  h('td', null, formatConfidence(notice.parseConfidence)),
                  h('td', null, h('span', { className: 'bom-chip' }, t(`technicalNoticeStatus_${notice.status || 'parsing'}`))),
                  h('td', null, formatDateTime(notice.updatedAt || notice.createdAt))
                )
              )
            : h('tr', null, h('td', { colSpan: 10, className: 'bom-empty-inline' }, t('technicalNoticeNoData')))
        )
      )
    )
  )
}

function TechnicalNoticeLineTable(props) {
  const t = props.t
  const lines = props.lines || []
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap bom-technical-notice-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-technical-notice-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('lineNo')),
          h('th', null, t('operationType')),
          h('th', null, t('bomSection')),
          h('th', null, t('originalMaterial')),
          h('th', null, t('targetMaterial')),
          h('th', null, t('quantity')),
          h('th', null, t('matchStatus')),
          h('th', null, t('reviewStatus')),
          h('th', null, t('evidence')),
          h('th', null, t('operation'))
        )
      ),
      h(
        'tbody',
        null,
        lines.length
          ? lines.map((line) =>
              h(TechnicalNoticeLineRow, {
                key: line.id,
                line,
                draft: props.drafts[line.id] || {},
                updateDraft: props.updateDraft,
                submitReview: props.submitReview,
                t,
                busy: props.busy,
                onOpenMatchDetail: props.onOpenMatchDetail,
                onOpenMaterialMerge: props.onOpenMaterialMerge
              })
            )
          : h('tr', null, h('td', { colSpan: 10, className: 'bom-empty-inline' }, props.emptyText || t('technicalNoticeNoLines')))
      )
    )
  )
}

function buildOriginalBomChangeGroups(rows, lines, drafts, filterOperationType) {
  const rowIndexesByMaterialKey = new Map()
  const linesByRowIndex = new Map()
  const addLines = []
  const unmatchedOriginalLines = []
  const lineCursorByMaterialKey = new Map()

  ;(rows || []).forEach((entry, index) => {
    const itemNumber = entry && entry.row ? entry.row.itemNumber : ''
    const key = normalizeMaterialKey(itemNumber)
    if (!key) return
    const bucket = rowIndexesByMaterialKey.get(key) || []
    bucket.push(index)
    rowIndexesByMaterialKey.set(key, bucket)
  })

  ;(lines || []).forEach((line) => {
    if (!line) return
    const operationType = line.operationType || 'replace'
    if (filterOperationType && operationType !== filterOperationType) {
      return
    }
    if (operationType === 'add') {
      addLines.push(line)
      return
    }

    const draft = line.id ? drafts[line.id] || {} : {}
    const key = normalizeMaterialKey(draft.finalOriginalMaterialNo || line.finalOriginalMaterialNo || line.originalMaterialNo)
    const rowIndexes = key ? rowIndexesByMaterialKey.get(key) : undefined

    if (!rowIndexes || !rowIndexes.length) {
      unmatchedOriginalLines.push(line)
      return
    }

    const cursor = lineCursorByMaterialKey.get(key) || 0
    const rowIndex = rowIndexes[Math.min(cursor, rowIndexes.length - 1)]
    lineCursorByMaterialKey.set(key, cursor + 1)

    const bucket = linesByRowIndex.get(rowIndex) || []
    bucket.push(line)
    linesByRowIndex.set(rowIndex, bucket)
  })

  return {
    linesByRowIndex,
    addLines,
    unmatchedOriginalLines
  }
}

function countTechnicalNoticeOperations(lines) {
  return (lines || []).reduce(
    (result, line) => {
      const operationType = line && line.operationType ? line.operationType : 'replace'
      result.all += 1
      if (operationType === 'delete') {
        result.delete += 1
      } else if (operationType === 'add') {
        result.add += 1
      } else {
        result.replace += 1
      }
      return result
    },
    {
      all: 0,
      replace: 0,
      delete: 0,
      add: 0
    }
  )
}

function normalizeMaterialKey(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase()
}

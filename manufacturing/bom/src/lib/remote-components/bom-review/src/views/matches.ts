import { React, h } from '../vendor'
import { usesKnowledgebaseRecall } from '../runtime'
import { MaterialTreeTable } from './maintenance-profiles'
import * as fmt from '../common/formatters'
const { field, statCard, operationTag, reviewStatus, matchReviewStatus, contractStatus, technicalDifferenceChipClass, decisionTag, formatRetrievalProvider, formatRetrievalMode, formatTraceRetrievalMode, formatProviderRetrievalMode, formatTraceValue, formatTraceProviderFilters, traceMergeMatchesCandidate, differenceStatusClass, differenceStatusTag, bomDifferenceLocation, materialRowDifferenceClass, productTitle, productSubTitle, recommendedBom, differenceSummary, joinLimited, agentReviewStatusLabel, agentReviewStatusTag, aiProfileStatusLabel, aiProfileStatusTag, productProfileStatusLabel, productProfileStatusTag, agentReviewDecisionLabel, agentReviewCandidateLabel, summarizeInline, agentReviewCompact, candidateList, confidenceBar, scoreFormulaCell, formulaPanel, formulaTermDetails, formatFormulaNumber, highlightText, formatConfidence, resolveText, buildDrafts, flattenMaterialTree, cleanMaterialDetail, attachTechnicalDataToProductRows, groupTechnicalRowsByLine, normalizeLineNo, collectProductTechnicalAttributes, collectProductTechnicalDifferences, valueOrDash, clippedText, expandableText, formatProtocolFeatures, formatSourceDocumentLabel, hasSourceDocumentFileRef, sourceDocumentBusyKey, normalizeSourceDocumentPayload, compactObject, formatDateTime, escapeRegExp } = fmt

export function MatchView(props) {
  const t = props.t
  const data = props.data || {}
  const items = data.items || []
  const stats = (data.summary && data.summary.stats) || {}
  const [filters, setFilters] = React.useState({
    reviewStatus: '',
    decision: '',
    agentReviewStatus: ''
  })
  const filteredItems = filterMatchItems(items, filters)
  function updateFilter(key, value) {
    setFilters((current) => Object.assign({}, current, { [key]: value }))
  }
  if (!items.length) {
    return h(
      'div',
      { className: 'bom-stack' },
      h(MatchWorkbench, props),
      h(
        'div',
        { className: 'bom-card bom-empty' },
        h('div', { className: 'bom-empty-title' }, t('matchEmptyTitle')),
        h('div', { className: 'bom-muted' }, t('matchEmptyHint'))
      )
    )
  }
  return h(
    'div',
    { className: 'bom-stack' },
    h(MatchWorkbench, props),
    h(
      'div',
      { className: 'bom-stats bom-match-stats' },
      statCard(stats.autoRecommended || 0, t('autoRecommended'), 'green'),
      statCard(stats.needsReview || 0, t('needsReview'), 'orange'),
      statCard(stats.noRecommendation || 0, t('noRecommendation')),
      statCard(stats.accepted || 0, t('accepted'), 'green')
    ),
    h(
      'section',
      { className: 'bom-card' },
      h(
        'div',
        { className: 'bom-card-title bom-match-card-title' },
        t('matchTitle'),
        h(
          'span',
          { className: 'bom-chip' },
          filteredItems.length === items.length
            ? t('totalCount', { count: items.length })
            : t('filteredTotalCount', { filtered: filteredItems.length, total: items.length })
        ),
        h(MatchFilters, {
          filters,
          t,
          onChange: updateFilter
        })
      ),
      h(MatchTable, Object.assign({}, props, { items: filteredItems }))
    )
  )
}

export function MatchFilters(props) {
  const filters = props.filters || {}
  const t = props.t
  return h(
    'div',
    { className: 'bom-match-filterbar' },
    h(
      'select',
      {
        className: 'xui-input bom-match-filter-select',
        value: filters.reviewStatus || '',
        onChange: (event) => props.onChange && props.onChange('reviewStatus', event.target.value),
        'aria-label': t('status')
      },
      h('option', { value: '' }, t('filterReviewAll')),
      h('option', { value: 'pending' }, t('filterReviewPending')),
      h('option', { value: 'accepted' }, t('filterReviewAccepted')),
      h('option', { value: 'changed' }, t('filterReviewChanged')),
      h('option', { value: 'rejected' }, t('filterReviewRejected'))
    ),
    h(
      'select',
      {
        className: 'xui-input bom-match-filter-select',
        value: filters.decision || '',
        onChange: (event) => props.onChange && props.onChange('decision', event.target.value),
        'aria-label': t('decision')
      },
      h('option', { value: '' }, t('filterDecisionAll')),
      h('option', { value: 'auto_recommended' }, t('filterDecisionAuto')),
      h('option', { value: 'needs_review' }, t('filterDecisionReview')),
      h('option', { value: 'no_recommendation' }, t('filterDecisionNone'))
    ),
    h(
      'select',
      {
        className: 'xui-input bom-match-filter-select',
        value: filters.agentReviewStatus || '',
        onChange: (event) => props.onChange && props.onChange('agentReviewStatus', event.target.value),
        'aria-label': t('agentReviewStatus')
      },
      h('option', { value: '' }, t('filterAgentReviewAll')),
      h('option', { value: 'none' }, t('filterAgentReviewNone')),
      h('option', { value: 'requested' }, t('filterAgentReviewRequested')),
      h('option', { value: 'dispatched' }, t('filterAgentReviewDispatched')),
      h('option', { value: 'completed' }, t('filterAgentReviewCompleted')),
      h('option', { value: 'failed' }, t('filterAgentReviewFailed'))
    )
  )
}

export function filterMatchItems(items, filters) {
  const reviewStatus = filters && filters.reviewStatus
  const decision = filters && filters.decision
  const agentReviewStatus = filters && filters.agentReviewStatus
  return (items || []).filter((item) => {
    if (reviewStatus && (item.reviewStatus || 'pending') !== reviewStatus) {
      return false
    }
    if (decision && item.decision !== decision) {
      return false
    }
    if (agentReviewStatus) {
      const status = item.agentReview && item.agentReview.status
      if (agentReviewStatus === 'none') {
        return !status
      }
      return status === agentReviewStatus
    }
    return true
  })
}

export function MatchWorkbench(props) {
  const t = props.t
  const draft = props.draft || {}
  const isMatching = props.busy === 'match_contract_products:match'
  const isIndexing = props.busy === 'index_imported_boms_to_knowledgebase:match'
  const contractOptions = ((props.data && props.data.meta && props.data.meta.contractOptions) || [])
  const knowledgebaseOptions = ((props.data && props.data.meta && props.data.meta.knowledgebaseOptions) || [])
  const useKnowledgebase = usesKnowledgebaseRecall(draft.retrievalProvider || 'multi')
  return h(
    'section',
    { className: 'bom-match-workbench' },
    h(
      'div',
      { className: useKnowledgebase ? 'bom-match-form' : 'bom-match-form bom-match-form-compact' },
      h(
        'label',
        { className: 'bom-field-control' },
        h('span', null, t('contractNo')),
        h(
          'select',
          {
            className: 'xui-input',
            value: draft.contractId || '',
            onChange: (event) => props.onSelectContract(event.target.value)
          },
          h('option', { value: '' }, contractOptions.length ? t('selectContract') : t('noContracts')),
          contractOptions.map((option) =>
            h('option', { key: option.id, value: option.id }, option.label || option.contractNo || option.id)
          )
        )
      ),
      h(
        'label',
        { className: 'bom-field-control' },
        h('span', null, t('retrievalProvider')),
        h(
          'select',
          {
            className: 'xui-input',
            value: draft.retrievalProvider || 'multi',
            onChange: (event) => props.updateDraft('retrievalProvider', event.target.value)
          },
          h('option', { value: 'multi' }, t('retrievalMulti')),
          h('option', { value: 'ontology' }, t('retrievalOntology')),
          h('option', { value: 'dual' }, t('retrievalDual')),
          h('option', { value: 'internal' }, t('retrievalInternal')),
          h('option', { value: 'knowledgebase' }, t('retrievalKnowledgebase'))
        )
      ),
      useKnowledgebase
        ? h(
            'label',
            { className: 'bom-field-control' },
            h('span', null, t('knowledgebaseId')),
            h(
              'select',
              {
                className: 'xui-input',
                value: draft.knowledgebaseId || '',
                onChange: (event) => props.updateDraft('knowledgebaseId', event.target.value)
              },
              h('option', { value: '' }, knowledgebaseOptions.length ? t('selectKnowledgebase') : t('noKnowledgebases')),
              knowledgebaseOptions.map((option) =>
                h('option', { key: option.id, value: option.id }, option.label || option.id)
              )
            )
          )
        : null,
      h(
        'label',
        { className: 'bom-field-control bom-field-small' },
        h('span', null, t('topK')),
        h('input', {
          className: 'xui-input',
          type: 'number',
          min: '1',
          max: '100',
          value: draft.topK || '5',
          onChange: (event) => props.updateDraft('topK', event.target.value)
        })
      ),
      h(
        'div',
        { className: 'bom-head-actions bom-match-actions' },
        h(
          'button',
          {
            className: 'xui-button xui-button-primary bom-blue',
            onClick: props.onRunMatch,
            disabled: isMatching || isIndexing
          },
          isMatching ? t('matching') : t('runMatch')
        ),
        useKnowledgebase
          ? h(
              'button',
              {
                className: 'xui-button',
                onClick: props.onIndexKnowledgebase,
                disabled: isMatching || isIndexing
              },
              isIndexing ? t('indexing') : t('indexKnowledgebase')
            )
          : null
      )
    )
  )
}

export function MatchTable(props) {
  const items = props.items || props.data.items || []
  const t = props.t
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap bom-match-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-match-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('productLine')),
          h('th', null, t('contractProduct')),
          h('th', null, t('recommendedBom')),
          h('th', null, t('similarity')),
          h('th', null, t('matchConfidence')),
          h('th', null, t('decision')),
          h('th', { className: 'bom-col-agent-review' }, t('agentReviewStatus')),
          h('th', null, t('differences')),
          h('th', null, t('candidateBoms')),
          h('th', null, t('reviewAction')),
          h('th', null, t('status'))
        )
      ),
      h(
        'tbody',
        null,
        items.length
          ? items.map((row) => {
          const aiReviewBusy = props.busy === `prepare_match_ai_review_chat_message:${row.id}`
          return h(
              'tr',
              { key: row.id || `${row.runId}:${row.lineNo}` },
              h('td', null, row.lineNo || '-'),
              h('td', null, h('div', { className: 'bom-match-product' }, productTitle(row.product), h('span', { className: 'bom-muted' }, productSubTitle(row.product)))),
              h('td', null, recommendedBom(row)),
              h('td', null, scoreFormulaCell(row.similarity, row.scoreAnalysis && row.scoreAnalysis.similarity, t)),
              h('td', null, scoreFormulaCell(row.confidence, row.scoreAnalysis && row.scoreAnalysis.confidence, t)),
              h('td', null, decisionTag(row.decision, t)),
              h('td', { className: 'bom-col-agent-review' }, agentReviewCompact(row, t, props.onOpenAgentReview)),
              h('td', null, differenceSummary(row.differences, t)),
              h('td', null, candidateList(row, row.topCandidates || [], props.onOpenCandidate)),
              h(
                'td',
                null,
                h(
                  'div',
                  { className: 'xui-actions' },
                  h(
                    'button',
                    {
                      className: 'xui-button xui-button-sm bom-approve',
                      onClick: () => props.runAction('accept_match', row.id, null),
                      disabled: !row.id || row.reviewStatus === 'accepted' || props.busy === `accept_match:${row.id}`
                    },
                    t('acceptMatch')
                  ),
                  h(
                    'button',
                    {
                      className: 'xui-button xui-button-sm bom-reject',
                      onClick: () => props.runAction('reject_match', row.id, { reviewComment: t('rejectedMatch') }),
                      disabled: !row.id || row.reviewStatus === 'rejected' || props.busy === `reject_match:${row.id}`
                    },
                    t('rejectMatch')
                  ),
                  h(
                    'button',
                    {
                      className: 'xui-button xui-button-sm bom-ai-review',
                      onClick: () => props.onAiReview && props.onAiReview(row),
                      disabled: !row.id || aiReviewBusy
                    },
                    aiReviewBusy ? t('aiReviewing') : t('aiReviewMatch')
                  )
                )
              ),
              h('td', null, h('div', { className: 'bom-status-stack' }, matchReviewStatus(row.reviewStatus, t)))
            )
        })
          : h('tr', null, h('td', { colSpan: 11, className: 'bom-empty-inline' }, t('noFilteredMatches')))
      )
    )
  )
}

export function CandidateDetailDrawer(props) {
  const detail = props.detail || {}
  const t = props.t
  const candidate = detail.candidate || {}
  const profile = detail.profile || {}
  const differences = (detail.differences && detail.differences.componentDifferences) || []
  const treeRows = flattenMaterialTree(detail.tree || [])
  const breakdown = detail.scoreBreakdown || candidate.scoreBreakdown || {}
  const scoreAnalysis = candidate.scoreAnalysis || (detail.match && detail.match.scoreAnalysis) || null
  const fields = profile.fields || {}
  const evidence = detail.evidence || candidate.evidence || []
  const trace = (detail.match && detail.match.trace) || {}
  const providerTraces = Array.isArray(trace.providers) ? trace.providers : []
  const traceDocumentRows = providerTraces.flatMap((provider) =>
    (Array.isArray(provider.documents) ? provider.documents : []).map((document) => ({
      provider: provider.provider,
      document
    }))
  )
  const mergeTraces = Array.isArray(trace.merges) ? trace.merges : []
  const candidateMergeTraces = mergeTraces.filter((item) => traceMergeMatchesCandidate(item, candidate))
  const visibleMergeTraces = candidateMergeTraces.length ? candidateMergeTraces : mergeTraces
  const traceCount = providerTraces.length + traceDocumentRows.length + visibleMergeTraces.length
  const [activeTab, setActiveTab] = React.useState('overview')

  React.useEffect(() => {
    setActiveTab('overview')
  }, [candidate.candidateKey])

  const tabs = [
    { key: 'overview', label: t('overview') },
    { key: 'components', label: t('componentFacts'), count: differences.length },
    { key: 'tree', label: t('bomTree'), count: treeRows.length },
    { key: 'evidence', label: t('evidence'), count: evidence.length },
    { key: 'trace', label: t('recallTrace'), count: traceCount }
  ]

  function renderScoreCard() {
    return h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('scoreBreakdown')),
      h(
        'div',
        { className: 'bom-score-grid' },
        field('Base', formatConfidence(breakdown.baseScore)),
        field('Component', formatConfidence(breakdown.componentScore)),
        field('Feature', formatConfidence(breakdown.featureCoverage)),
        field('Retrieval', formatConfidence(breakdown.retrievalScore)),
        field('Penalty', formatConfidence(breakdown.penalty)),
        field('Final', formatConfidence(breakdown.finalSimilarity || candidate.score))
      )
    )
  }

  function renderFormulaCard() {
    if (!scoreAnalysis) return null
    return h(
      'section',
      { className: 'bom-card bom-formula-card' },
      h('div', { className: 'bom-card-title' }, t('scoreFormulaDetails')),
      h(
        'div',
        { className: 'bom-formula-panels' },
        formulaPanel(t('similarityFormula'), scoreAnalysis.similarity, t),
        formulaPanel(t('confidenceFormula'), scoreAnalysis.confidence, t)
      )
    )
  }

  function renderProfileCard() {
    return h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('bomProfile')),
      h(
        'div',
        { className: 'bom-score-grid' },
        Object.keys(fields)
          .filter((key) => fields[key])
          .slice(0, 24)
          .map((key) => field(key, fields[key]))
      )
    )
  }

  function renderComponentTable() {
    return h(
      'section',
      { className: 'bom-card bom-detail-fill-card' },
      h('div', { className: 'bom-card-title' }, t('componentFacts')),
      h(
        'div',
        { className: 'xui-table-wrap bom-table-wrap bom-detail-table-wrap bom-detail-diff-wrap' },
        h(
          'table',
          { className: 'xui-table bom-table bom-detail-diff-table' },
          h(
            'thead',
            null,
              h(
                'tr',
                null,
                h('th', null, t('componentFacts')),
                h('th', null, t('bomTreeLocation')),
                h('th', null, t('targetValue')),
                h('th', null, t('currentBomValue')),
                h('th', null, t('differenceStatus')),
                h('th', null, t('suggestion'))
              )
          ),
          h(
            'tbody',
            null,
            differences.length
                ? differences.slice(0, 160).map((item, index) =>
                    h(
                      'tr',
                      { key: `${item.component}:${item.featureKey}:${index}` },
                      h('td', null, [item.component, item.featureKey].filter(Boolean).join(' / ')),
                      h('td', null, bomDifferenceLocation(item)),
                      h('td', null, valueOrDash(item.targetValue || item.quantity)),
                      h('td', null, valueOrDash(item.bomValue || item.bomQuantity)),
                      h('td', null, differenceStatusTag(item.status)),
                      h('td', null, valueOrDash(item.suggestion))
                    )
                  )
                : h('tr', null, h('td', { colSpan: 6, className: 'bom-muted' }, t('noComponentDifferences')))
          )
        )
      )
    )
  }

  function renderBomTree() {
    return h(
      'section',
      { className: 'bom-card bom-detail-fill-card' },
      h('div', { className: 'bom-card-title' }, t('bomTree')),
      h(MaterialTreeTable, {
        rows: treeRows,
        t,
        wrapClassName: 'bom-detail-table-wrap bom-detail-tree-wrap',
        showDifferenceColumn: true
      })
    )
  }

  function renderEvidence() {
    return h(
      'section',
      { className: 'bom-card bom-detail-fill-card' },
      h('div', { className: 'bom-card-title' }, t('evidence')),
      h(
        'div',
        { className: 'bom-evidence-list' },
        evidence.length
          ? evidence.slice(0, 120).map((item, index) =>
              h(
                'div',
                { className: 'bom-evidence-item', key: `${item.label || item.source || 'evidence'}:${index}` },
                h(
                  'div',
                  { className: 'bom-evidence-head' },
                  h('span', { className: 'bom-code' }, valueOrDash(item.label)),
                  h('span', { className: 'bom-muted' }, valueOrDash(item.source))
                ),
                item.bomValue ? h('div', { className: 'bom-muted' }, valueOrDash(item.bomValue)) : null,
                item.text ? h('div', { className: 'bom-evidence-text' }, item.text) : null
              )
            )
          : h('div', { className: 'bom-empty-inline' }, t('noEvidence'))
      )
    )
  }

  function renderTraceTable(title, headers, rows, renderRow) {
    return h(
      'section',
      { className: 'bom-card bom-detail-fill-card' },
      h('div', { className: 'bom-card-title' }, title),
      h(
        'div',
        { className: 'xui-table-wrap bom-table-wrap bom-detail-table-wrap bom-detail-diff-wrap' },
        h(
          'table',
          { className: 'xui-table bom-table bom-detail-diff-table' },
          h(
            'thead',
            null,
            h('tr', null, headers.map((header) => h('th', { key: header }, header)))
          ),
          h(
            'tbody',
            null,
            rows.length
              ? rows.map(renderRow)
              : h('tr', null, h('td', { colSpan: headers.length, className: 'bom-muted' }, t('traceNoData')))
          )
        )
      )
    )
  }

  function renderTrace() {
    if (!traceCount && !trace.productQuery) {
      return h('div', { className: 'bom-empty-inline' }, t('traceNoData'))
    }
    return h(
      'div',
      { className: 'bom-trace-layout' },
      h(
        'section',
        { className: 'bom-card bom-trace-card' },
        h('div', { className: 'bom-card-title' }, t('traceOverview')),
        h(
          'div',
          { className: 'bom-score-grid bom-trace-grid' },
          field(t('retrievalProvider'), formatRetrievalProvider(trace.retrievalProvider, t)),
          field(t('retrievalMode'), formatTraceRetrievalMode(trace, t)),
          field(t('knowledgebaseId'), formatTraceValue(trace.knowledgebaseIds)),
          field(t('topK'), valueOrDash(trace.topK)),
          field(t('scoreThreshold'), formatFormulaNumber(trace.scoreThreshold)),
          field(t('traceFinalDecision'), decisionTag(trace.finalDecision, t)),
          field(t('traceSelectedCandidate'), valueOrDash(trace.selectedCandidateKey)),
          field(t('traceRecommendedCandidate'), valueOrDash(trace.recommendedCandidateKey)),
          field(t('traceGraphStatus'), expandableText(formatTraceValue(trace.graphStatuses), 110))
        )
      ),
      h(
        'section',
        { className: 'bom-card bom-trace-card' },
        h('div', { className: 'bom-card-title' }, t('traceQuery')),
        h(
          'div',
          { className: 'bom-score-grid bom-trace-grid bom-trace-query-grid' },
          field(t('traceQuery'), expandableText(trace.productQuery, 220)),
          field(t('traceFilter'), expandableText(formatTraceProviderFilters(providerTraces), 180)),
          field(t('traceWarnings'), expandableText(formatTraceValue(trace.warnings), 180))
        )
      ),
      renderTraceTable(
        t('traceProviders'),
        [
          t('traceProvider'),
          t('traceRequested'),
          t('traceMode'),
          t('topK'),
          t('scoreThreshold'),
          t('traceRecalled'),
          t('traceCandidates'),
          t('traceWarnings')
        ],
        providerTraces,
        (item, index) =>
          h(
            'tr',
            { key: `${item.provider || 'provider'}:${index}` },
            h('td', null, formatRetrievalProvider(item.provider, t)),
            h('td', null, item.requested ? 'Y' : '-'),
            h('td', null, formatProviderRetrievalMode(item, t)),
            h('td', null, valueOrDash(item.k)),
            h('td', null, formatFormulaNumber(item.scoreThreshold)),
            h('td', null, valueOrDash(item.recalledCount)),
            h('td', null, valueOrDash(item.candidateCount)),
            h('td', null, expandableText(formatTraceValue(item.warnings), 160))
          )
      ),
      renderTraceTable(
        t('traceDocuments'),
        [
          t('traceProvider'),
          t('traceRank'),
          t('traceScore'),
          t('itemNumber'),
          t('traceMapping'),
          t('traceChunk'),
          t('traceContentPreview')
        ],
        traceDocumentRows,
        (row, index) => {
          const document = row.document || {}
          return h(
            'tr',
            { key: `${row.provider || 'kb'}:${document.rank || index}` },
            h('td', null, formatRetrievalProvider(row.provider, t)),
            h('td', null, valueOrDash(document.rank)),
            h('td', null, formatConfidence(document.score)),
            h(
              'td',
              null,
              expandableText(
                [document.itemNumber || document.rootId || document.productCode, document.version].filter(Boolean).join(' / '),
                80
              )
            ),
            h(
              'td',
              null,
              expandableText(
                [document.mappingStatus, document.mappingMethod, document.mappedCandidateKey].filter(Boolean).join(' / '),
                120
              )
            ),
            h('td', null, expandableText([document.chunkType, document.componentGroup].filter(Boolean).join(' / '), 90)),
            h('td', null, expandableText(document.contentPreview, 180))
          )
        }
      ),
      renderTraceTable(
        t('traceMerges'),
        [
          t('traceDedupeKey'),
          t('traceProvidersLabel'),
          t('traceMergeBonus'),
          t('traceFinalScore'),
          t('traceFinalConfidence'),
          t('traceReason')
        ],
        visibleMergeTraces,
        (item, index) =>
          h(
            'tr',
            { key: `${item.candidateKey || item.dedupeKey || 'merge'}:${index}` },
            h('td', null, expandableText(item.dedupeKey || item.candidateKey, 120)),
            h('td', null, expandableText(formatTraceValue(item.providers), 120)),
            h('td', null, formatFormulaNumber(item.mergeBonus)),
            h('td', null, formatConfidence(item.finalScore)),
            h('td', null, formatConfidence(item.finalConfidence)),
            h('td', null, expandableText(item.reason, 160))
          )
      )
    )
  }

  function renderActiveTab() {
    if (activeTab === 'components') return renderComponentTable()
    if (activeTab === 'tree') return renderBomTree()
    if (activeTab === 'evidence') return renderEvidence()
    if (activeTab === 'trace') return renderTrace()
    return h('div', { className: 'bom-detail-overview' }, renderScoreCard(), renderFormulaCard(), renderProfileCard())
  }

  return h(
    'div',
    { className: 'bom-detail-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'aside',
      { className: 'bom-detail-drawer' },
      h(
        'div',
        { className: 'bom-detail-head' },
        h(
          'div',
          null,
          h('div', { className: 'bom-card-title' }, t('candidateDetail')),
          h(
            'div',
            { className: 'bom-muted' },
            [candidate.itemNumber || candidate.rootId || candidate.candidateKey, candidate.name, candidate.version]
              .filter(Boolean)
              .join(' / ') || '-'
          )
        ),
        h(
          'div',
          { className: 'bom-detail-head-actions' },
          h(
            'button',
            {
              className: 'xui-button xui-button-primary bom-green',
              onClick: () => props.onAccept && props.onAccept(detail),
              disabled: !detail.match || !detail.match.id || !candidate.candidateKey
            },
            t('acceptThisCandidate')
          ),
          h(
            'button',
            { className: 'xui-button', onClick: props.onClose },
            t('closeDetail')
          )
        )
      ),
      h(
        'div',
        { className: 'bom-detail-body' },
        props.loading
          ? h('div', { className: 'xui-notice' }, t('loadingData'))
          : h(
              React.Fragment,
              null,
              candidate.detailAvailable === false
                ? h('div', { className: 'bom-warning' }, t('detailUnavailable'))
                : null,
              h(
                'div',
                { className: 'bom-detail-tabs', role: 'tablist' },
                tabs.map((tab) =>
                  h(
                    'button',
                    {
                      key: tab.key,
                      type: 'button',
                      role: 'tab',
                      'aria-selected': activeTab === tab.key,
                      className: activeTab === tab.key ? 'bom-detail-tab active' : 'bom-detail-tab',
                      onClick: () => setActiveTab(tab.key)
                    },
                    tab.label,
                    typeof tab.count === 'number' ? h('span', { className: 'bom-detail-tab-count' }, tab.count) : null
                  )
                )
              ),
              h(
                'div',
                { className: 'bom-detail-panel' },
                renderActiveTab()
              )
            )
      )
    )
  )
}

export function AgentReviewDrawer(props) {
  const row = props.row || {}
  const review = row.agentReview || {}
  const t = props.t
  const assessments = Array.isArray(review.candidateAssessments) ? review.candidateAssessments : []
  const reasons = Array.isArray(review.differenceReasons) ? review.differenceReasons : []
  const questions = Array.isArray(review.openQuestions) ? review.openQuestions : []

  function renderConclusionItem(label, value) {
    return h(
      'div',
      { className: 'bom-agent-review-conclusion-item' },
      h('div', { className: 'bom-agent-review-conclusion-label' }, label),
      h('div', { className: 'bom-agent-review-conclusion-value' }, value || '-')
    )
  }

  function renderTokenList(values, className) {
    const items = (values || []).filter(Boolean).slice(0, 5)
    return items.length
      ? h(
          'div',
          { className: 'bom-agent-review-token-list' },
          items.map((item, index) => h('span', { className, key: `${item}:${index}` }, item))
        )
      : h('span', { className: 'bom-muted' }, '-')
  }

  function renderAssessmentTable() {
    return h(
      'section',
      { className: 'bom-card bom-agent-review-section' },
      h('div', { className: 'bom-card-title' }, t('agentReviewCandidateAssessments')),
      h(
        'div',
        { className: 'xui-table-wrap bom-table-wrap bom-agent-review-table-wrap' },
        h(
          'table',
          { className: 'xui-table bom-table bom-agent-review-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, t('candidateBoms')),
              h('th', null, t('agentReviewSummary')),
              h('th', null, t('agentReviewStrengths')),
              h('th', null, t('agentReviewRisks')),
              h('th', null, t('agentReviewDifferenceSummary'))
            )
          ),
          h(
            'tbody',
            null,
            assessments.length
              ? assessments.map((item, index) => {
                  const label = agentReviewCandidateLabel(row, item.candidateKey) || item.itemNumber || item.candidateKey || `#${index + 1}`
                  return h(
                    'tr',
                    { key: `${item.candidateKey || 'candidate'}:${index}` },
                    h('td', null, h('span', { className: 'bom-code' }, label)),
                    h('td', null, valueOrDash(item.summary)),
                    h('td', null, renderTokenList(item.strengths, 'bom-agent-review-token good')),
                    h('td', null, renderTokenList(item.risks, 'bom-agent-review-token risk')),
                    h('td', null, valueOrDash(item.differenceSummary))
                  )
                })
              : h('tr', null, h('td', { colSpan: 5, className: 'bom-empty-inline' }, '-'))
          )
        )
      )
    )
  }

  function renderReasonTable() {
    return h(
      'section',
      { className: 'bom-card bom-agent-review-section' },
      h('div', { className: 'bom-card-title' }, t('agentReviewDifferenceReasons')),
      h(
        'div',
        { className: 'xui-table-wrap bom-table-wrap bom-agent-review-table-wrap' },
        h(
          'table',
          { className: 'xui-table bom-table bom-agent-review-table bom-agent-review-reason-table' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, t('agentReviewReasonSubject')),
              h('th', null, t('targetValue')),
              h('th', null, t('currentBomValue')),
              h('th', null, t('differenceStatus')),
              h('th', null, t('agentReviewReasonText')),
              h('th', null, t('agentReviewEvidence'))
            )
          ),
          h(
            'tbody',
            null,
            reasons.length
              ? reasons.map((item, index) => {
                  const subject = [item.category, item.field, item.component].filter(Boolean).join(' / ')
                  return h(
                    'tr',
                    { key: `${subject || 'reason'}:${index}` },
                    h('td', null, subject ? h('span', { className: 'bom-code' }, subject) : h('span', { className: 'bom-muted' }, '-')),
                    h('td', null, valueOrDash(item.targetValue)),
                    h('td', null, valueOrDash(item.bomValue)),
                    h('td', null, item.status ? differenceStatusTag(item.status) : h('span', { className: 'bom-muted' }, '-')),
                    h('td', null, valueOrDash(item.reason)),
                    h('td', null, Array.isArray(item.evidence) && item.evidence.length ? item.evidence.slice(0, 4).join('；') : h('span', { className: 'bom-muted' }, '-'))
                  )
                })
              : h('tr', null, h('td', { colSpan: 6, className: 'bom-empty-inline' }, '-'))
          )
        )
      )
    )
  }

  function renderQuestions() {
    return h(
      'section',
      { className: 'bom-card bom-agent-review-section' },
      h('div', { className: 'bom-card-title' }, t('agentReviewOpenQuestions')),
      questions.length
        ? h(
            'ol',
            { className: 'bom-agent-review-question-list' },
            questions.map((item, index) => h('li', { key: `question:${index}` }, item))
          )
        : h('div', { className: 'bom-empty-inline' }, '-')
    )
  }

  return h(
    'div',
    { className: 'bom-detail-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'aside',
      { className: 'bom-detail-drawer bom-agent-review-drawer' },
      h(
        'div',
        { className: 'bom-detail-head' },
        h(
          'div',
          { className: 'bom-agent-review-title' },
          h('div', { className: 'bom-card-title' }, t('agentReviewDetail')),
          h('div', { className: 'bom-muted' }, [row.lineNo ? `${t('productLine')} ${row.lineNo}` : '', productTitle(row.product)].filter(Boolean).join(' / ') || '-')
        ),
        h('button', { className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-detail-body bom-agent-review-body' },
        review.status
          ? h(
              React.Fragment,
              null,
              h(
                'section',
                { className: 'bom-agent-review-conclusion' },
                h('div', { className: 'bom-agent-review-conclusion-title' }, t('agentReviewConclusion')),
                h(
                  'div',
                  { className: 'bom-agent-review-conclusion-grid' },
                  renderConclusionItem(t('agentReviewStatus'), agentReviewStatusTag(review, t) || '-'),
                  renderConclusionItem(t('agentReviewDecision'), agentReviewDecisionLabel(review.decision, t) || '-'),
                  renderConclusionItem(t('agentReviewRecommendation'), review.recommendedCandidateKey ? agentReviewCandidateLabel(row, review.recommendedCandidateKey) : '-'),
                  renderConclusionItem(t('agentReviewConfidence'), formatConfidence(review.confidence))
                ),
                review.summary
                  ? h('div', { className: 'bom-agent-review-conclusion-summary' }, h('strong', null, `${t('agentReviewSummary')}: `), review.summary)
                  : null,
                review.errorMessage ? h('div', { className: 'bom-conf-low bom-agent-review-conclusion-summary' }, review.errorMessage) : null
              ),
              renderAssessmentTable(),
              renderReasonTable(),
              renderQuestions()
            )
          : h('div', { className: 'bom-warning' }, t('noAgentReview'))
      )
    )
  )
}

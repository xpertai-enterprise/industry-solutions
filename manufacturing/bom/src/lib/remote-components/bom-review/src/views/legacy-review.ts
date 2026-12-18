import { h } from '../vendor'
import * as fmt from '../common/formatters'
const { field, statCard, operationTag, reviewStatus, matchReviewStatus, contractStatus, technicalDifferenceChipClass, decisionTag, formatRetrievalProvider, formatRetrievalMode, formatTraceRetrievalMode, formatProviderRetrievalMode, formatTraceValue, formatTraceProviderFilters, traceMergeMatchesCandidate, differenceStatusClass, differenceStatusTag, bomDifferenceLocation, materialRowDifferenceClass, productTitle, productSubTitle, recommendedBom, differenceSummary, joinLimited, agentReviewStatusLabel, agentReviewStatusTag, aiProfileStatusLabel, aiProfileStatusTag, productProfileStatusLabel, productProfileStatusTag, agentReviewDecisionLabel, agentReviewCandidateLabel, summarizeInline, agentReviewCompact, candidateList, confidenceBar, scoreFormulaCell, formulaPanel, formulaTermDetails, formatFormulaNumber, highlightText, formatConfidence, resolveText, buildDrafts, flattenMaterialTree, cleanMaterialDetail, attachTechnicalDataToProductRows, groupTechnicalRowsByLine, normalizeLineNo, collectProductTechnicalAttributes, collectProductTechnicalDifferences, valueOrDash, clippedText, expandableText, formatProtocolFeatures, formatSourceDocumentLabel, hasSourceDocumentFileRef, sourceDocumentBusyKey, normalizeSourceDocumentPayload, compactObject, formatDateTime, escapeRegExp } = fmt

export function AnalysisView(props) {
  const workOrder = props.workOrder || {}
  const items = props.items || []
  const highlights = workOrder.sourceHighlights || []
  const t = props.t
  return h(
    'div',
    { className: 'bom-stack' },
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('workOrderInfo'), h('span', { className: 'bom-chip' }, t('noticeParse'))),
      h(
        'div',
        { className: 'bom-fields' },
        field(t('workOrderNo'), workOrder.workOrderNo || '-'),
        field(t('motorModel'), workOrder.motorModel || '-'),
        field(t('ratedPower'), workOrder.ratedPower || '-'),
        field(t('explosionProofMark'), workOrder.explosionProofMark || '-'),
        field(t('wiringMode'), workOrder.wiringMode || '-'),
        field(t('bearingBrand'), workOrder.bearingBrand || '-'),
        field(t('noticeDate'), workOrder.noticeDate || '-'),
        field(t('parseConfidence'), formatConfidence(workOrder.parseConfidence), 'good')
      )
    ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('sourceHighlights')),
      h(
        'div',
        { className: 'bom-source' },
        highlights.length
          ? highlights.map((item, index) =>
              h(
                'p',
                { key: `${item.text}:${index}` },
                highlightText(item.text || '', item.tokens || [])
              )
            )
          : h('p', null, t('noSourceHighlights'))
      )
    ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('bomChangeDetails'), h('span', { className: 'bom-chip' }, t('totalCount', { count: items.length }))),
      h(ChangeTable, { items, readonly: true, t })
    )
  )
}

export function ReviewView(props) {
  const items = props.items || []
  const stats = props.stats || {}
  const warnings = props.warnings || []
  const t = props.t
  return h(
    'div',
    { className: 'bom-stack' },
    h(
      'div',
      { className: 'bom-stats' },
      statCard(stats.pending || 0, t('pendingCount')),
      statCard(stats.confirmed || 0, t('confirmed'), 'green'),
      statCard(stats.modified || 0, t('modified'), 'orange'),
      statCard(stats.total || 0, t('totalToProcess'))
    ),
    warnings[0] &&
      h(
        'div',
        { className: 'bom-warning' },
        warnings[0].message || t('defaultWarning')
      ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('reviewDetails')),
      h(ReviewTable, props)
    ),
    h(
      'div',
      { className: 'bom-learning' },
      t('learningTip')
    ),
    h(
      'div',
      { className: 'bom-bottom-actions' },
      h(
        'button',
        {
          className: 'xui-button',
          onClick: props.onCommit,
          disabled: props.busy === 'commit_bom:workOrder'
        },
        props.busy === 'commit_bom:workOrder' ? t('creating') : t('createBom')
      )
    )
  )
}

export function ChangeTable(props) {
  const items = props.items || []
  const t = props.t
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('bomSection')),
          h('th', null, t('operationType')),
          h('th', null, t('beforeCode')),
          h('th', null, t('afterCode')),
          h('th', null, t('quantity')),
          h('th', null, t('confidence'))
        )
      ),
      h(
        'tbody',
        null,
        items.map((row) =>
          h(
            'tr',
            { key: row.id },
            h('td', null, row.bomSection || '-'),
            h('td', null, operationTag(row.operationType, t)),
            h('td', null, row.beforeCode || '-'),
            h('td', { className: row.afterCode ? 'bom-code' : '' }, row.afterCode || '-'),
            h('td', null, row.quantity || '-'),
            h('td', null, confidenceBar(row.confidence))
          )
        )
      )
    )
  )
}

export function ReviewTable(props) {
  const items = props.items || []
  const t = props.t
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-review-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('index')),
          h('th', null, t('section')),
          h('th', null, t('operation')),
          h('th', null, t('beforeCode')),
          h('th', null, t('afterOrNewCode')),
          h('th', null, t('quantity')),
          h('th', null, t('confidence')),
          h('th', null, t('reviewAction')),
          h('th', null, t('status'))
        )
      ),
      h(
        'tbody',
        null,
        items.map((row, index) => {
          const draft = props.drafts[row.id] || {}
          return h(
            'tr',
            { key: row.id },
            h('td', null, index + 1),
            h('td', null, row.bomSection || '-'),
            h('td', null, operationTag(row.operationType, t)),
            h('td', null, row.beforeCode || '-'),
            h(
              'td',
              null,
              h('input', {
                className: `xui-input bom-inline-input ${row.confidence < 0.8 ? 'bom-input-warn' : ''}`,
                value: draft.afterCode || '',
                onChange: (event) => props.updateDraft(row.id, 'afterCode', event.target.value)
              })
            ),
            h(
              'td',
              null,
              h('input', {
                className: 'xui-input bom-qty-input',
                value: draft.quantity || '',
                onChange: (event) => props.updateDraft(row.id, 'quantity', event.target.value)
              })
            ),
            h('td', null, confidenceBar(row.confidence)),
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
                    onClick: () => props.runAction('approve_change', row.id, null),
                    disabled: props.busy === `approve_change:${row.id}`
                  },
                  '✓'
                ),
                h(
                  'button',
                  {
                    className: 'xui-button xui-button-sm bom-edit',
                    onClick: () =>
                      props.runAction('edit_change', row.id, {
                        beforeCode: row.beforeCode,
                        afterCode: draft.afterCode,
                        quantity: draft.quantity
                      }),
                    disabled: props.busy === `edit_change:${row.id}`
                  },
                  '✎'
                ),
                h(
                  'button',
                  {
                    className: 'xui-button xui-button-sm bom-reject',
                    onClick: () => props.runAction('reject_change', row.id, { reviewComment: t('rejectComment') }),
                    disabled: props.busy === `reject_change:${row.id}`
                  },
                  '×'
                )
              )
            ),
            h('td', null, reviewStatus(row.reviewStatus, t))
          )
        })
      )
    )
  )
}

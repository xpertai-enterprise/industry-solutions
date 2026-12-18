import { React, h } from '../vendor'
import { isObject, normalizeLocale } from '../runtime'

export function field(label, value, tone = '') {
  return h('div', { className: 'bom-field' }, h('div', { className: 'bom-field-label' }, label), h('div', { className: tone === 'good' ? 'bom-field-value bom-good' : 'bom-field-value' }, value))
}

export function statCard(value, label, tone = '') {
  return h('div', { className: 'bom-stat-card' }, h('div', { className: tone ? `bom-stat-value ${tone}` : 'bom-stat-value' }, value), h('div', { className: 'bom-muted' }, label))
}

export function operationTag(operationType, t) {
  const map = {
    add: [t('add'), 'bom-tag-add'],
    modify: [t('modify'), 'bom-tag-modify'],
    delete: [t('delete'), 'bom-tag-delete']
  }
  const item = map[operationType] || [operationType || '-', '']
  return h('span', { className: `bom-op-tag ${item[1]}` }, item[0])
}

export function reviewStatus(status, t) {
  const map = {
    pending: t('pending'),
    confirmed: t('confirmed'),
    modified: t('modified'),
    rejected: t('rejected')
  }
  return h('span', { className: `bom-review-status ${status || 'pending'}` }, map[status] || status || t('pending'))
}

export function matchReviewStatus(status, t) {
  const map = {
    pending: t('pending'),
    accepted: t('acceptedMatch'),
    changed: t('modified'),
    rejected: t('rejectedMatch')
  }
  return h('span', { className: `bom-review-status ${status || 'pending'}` }, map[status] || status || t('pending'))
}

export function contractStatus(status, t) {
  if (!status) {
    return valueOrDash(status)
  }
  return h('span', { className: `bom-chip bom-contract-status ${status}` }, t(status) || status)
}

export function technicalDifferenceChipClass(count) {
  return count > 0 ? 'bom-chip bom-chip-destructive' : 'bom-chip bom-chip-muted'
}

export function decisionTag(decision, t) {
  const map = {
    auto_recommended: [t('autoRecommendedDecision'), 'bom-tag-add'],
    needs_review: [t('needsReviewDecision'), 'bom-tag-modify'],
    no_recommendation: [t('noRecommendationDecision'), 'bom-tag-delete']
  }
  const item = map[decision] || [decision || '-', '']
  return h('span', { className: `bom-op-tag ${item[1]}` }, item[0])
}

export function formatRetrievalProvider(provider, t) {
  const labels = {
    internal: t('retrievalInternal'),
    knowledgebase: t('retrievalKnowledgebase'),
    ontology: t('retrievalOntology'),
    dual: t('retrievalDual'),
    multi: t('retrievalMulti')
  }
  return labels[provider] || valueOrDash(provider)
}

export function formatRetrievalMode(requestedMode, effectiveMode, defaultLabel = '') {
  if (requestedMode && effectiveMode && requestedMode !== effectiveMode) {
    return `${requestedMode} -> ${effectiveMode}`
  }
  return valueOrDash(effectiveMode || requestedMode || defaultLabel)
}

export function formatTraceRetrievalMode(trace, t) {
  const usesKnowledgebase =
    trace && Array.isArray(trace.recallProviders) && trace.recallProviders.includes('knowledgebase')
  return formatRetrievalMode(
    trace && trace.requestedRetrievalMode,
    trace && trace.retrievalMode,
    usesKnowledgebase ? t('knowledgebaseDefaultMode') : undefined
  )
}

export function formatProviderRetrievalMode(providerTrace, t) {
  return formatRetrievalMode(
    providerTrace && providerTrace.requestedRetrievalMode,
    providerTrace && providerTrace.retrievalMode,
    providerTrace && providerTrace.provider === 'knowledgebase' ? t('knowledgebaseDefaultMode') : undefined
  )
}

export function formatTraceValue(value) {
  if (value === undefined || value === null || value === '') return '-'
  if (Array.isArray(value)) {
    const values = value.map((item) => formatTraceValue(item)).filter((item) => item !== '-')
    return values.length ? values.join(', ') : '-'
  }
  if (isObject(value)) {
    try {
      return JSON.stringify(value)
    } catch (_error) {
      return String(value)
    }
  }
  return String(value)
}

export function formatTraceProviderFilters(providerTraces) {
  const values = (providerTraces || [])
    .map((provider) => {
      if (!provider || !provider.filter) return ''
      return `${provider.provider || '-'}: ${formatTraceValue(provider.filter)}`
    })
    .filter(Boolean)
  return values.length ? values.join(' | ') : '-'
}

export function traceMergeMatchesCandidate(item, candidate) {
  const candidateKey = candidate && candidate.candidateKey
  if (!candidateKey) return true
  return [item && item.candidateKey, item && item.existingCandidateKey, item && item.incomingCandidateKey].includes(candidateKey)
}

export function differenceStatusClass(status) {
  if (status === '沿用') return 'bom-tag-add'
  if (status === '需确认' || status === '数量调整' || status === '无法判断') return 'bom-tag-modify'
  return 'bom-tag-delete'
}

export function differenceStatusTag(status) {
  return h('span', { className: `bom-op-tag ${differenceStatusClass(status)}` }, valueOrDash(status))
}

export function bomDifferenceLocation(item) {
  const text = [item.bomItemPath, item.bomItemNumber, item.bomItemName].filter(Boolean).join(' / ')
  return text ? h('span', { className: 'bom-cell-wrap', title: text }, text) : h('span', { className: 'bom-muted' }, '-')
}

export function materialRowDifferenceClass(markers) {
  if (!markers || !markers.length) return ''
  const statuses = markers.map((marker) => marker.status)
  if (statuses.some((status) => status === '替换' || status === '删除候选' || status === '新增')) {
    return 'bom-material-diff-row destructive'
  }
  if (statuses.some((status) => status === '需确认' || status === '数量调整' || status === '无法判断')) {
    return 'bom-material-diff-row warning'
  }
  return 'bom-material-diff-row matched'
}

export function productTitle(product) {
  if (!product) return '-'
  return [product.model, product.frameSize, product.capacityKw || product.power].filter(Boolean).join(' / ') || product.productName || product.rawText || '-'
}

export function productSubTitle(product) {
  if (!product) return '-'
  return [product.voltage, product.poles ? `${product.poles}P` : '', product.mountingMode, product.terminalBoxPosition, product.remark]
    .filter(Boolean)
    .join(' · ') || '-'
}

export function recommendedBom(row) {
  const fallback = row && row.topCandidates && row.topCandidates[0]
  const itemNumber = (row && row.recommendedItemNumber) || (fallback && fallback.itemNumber)
  const rootId = (row && row.recommendedRootId) || (fallback && fallback.rootId)
  if (!row || (!itemNumber && !rootId && !row.recommendedCandidateKey)) {
    return h('span', { className: 'bom-muted' }, '-')
  }
  return h(
    'div',
    { className: 'bom-match-bom' },
    h('div', { className: 'bom-code' }, itemNumber || rootId || row.recommendedCandidateKey),
    h('div', null, row.recommendedName || (fallback && fallback.name) || '-'),
    h('div', { className: 'bom-muted' }, row.recommendedVersion || (fallback && fallback.version) || '-')
  )
}

export function differenceSummary(differences, t) {
  const diff = differences || {}
  const conflicts = diff.conflicts || []
  const protocolMissing = (diff.protocolFeatures && diff.protocolFeatures.missing) || []
  const componentMissing = (diff.bomComponents && diff.bomComponents.missing) || []
  const componentDiffs = (diff.componentDifferences || []).filter((item) => item.status && item.status !== '沿用')
  const missing = diff.missingInformation || []
  const technicalConflicts = (diff.contractTechnicalDifferences || []).filter((item) => item.status === 'pending' || item.status === 'needs_correction')
  const lines = []
  if (conflicts.length) {
    lines.push(`${t('baseSpecificationDiff')}: ${joinLimited(conflicts.map((item) => item.label), 8)}`)
  }
  if (protocolMissing.length) {
    lines.push(`${t('protocolMissing')}: ${joinLimited(protocolMissing, 8)}`)
  }
  if (componentMissing.length) {
    lines.push(`${t('componentMissing')}: ${joinLimited(componentMissing, 8)}`)
  }
  componentDiffs.forEach((item) => {
    lines.push(`${t('componentFacts')}: ${[item.component, item.featureKey, item.status].filter(Boolean).join('/')}`)
  })
  if (technicalConflicts.length) {
    lines.push(`${t('pendingTechnicalConflict')}: ${joinLimited(technicalConflicts.map((item) => item.label || item.attributeKey), 8)}`)
  }
  missing.forEach((item) => {
    lines.push(item)
  })
  const visible = lines.slice(0, 5)
  const hiddenCount = Math.max(0, lines.length - visible.length)
  return h(
    'div',
    { className: 'bom-diff-summary' },
    visible.map((line, index) => h('div', { key: `diff:${index}` }, line)),
    hiddenCount ? h('div', { className: 'bom-muted' }, t('moreDifferences', { count: hiddenCount })) : null,
    !visible.length ? h('span', { className: 'bom-good' }, 'OK') : null
  )
}

export function joinLimited(values, limit) {
  const list = (values || []).filter(Boolean).map((item) => String(item))
  const visible = list.slice(0, limit || 6)
  const suffix = list.length > visible.length ? `, +${list.length - visible.length}` : ''
  return `${visible.join(', ')}${suffix}`
}

export function agentReviewStatusLabel(review, t) {
  const status = review && review.status
  const labels = {
    requested: t('agentReviewRequested'),
    dispatched: t('agentReviewDispatched'),
    completed: t('agentReviewCompleted'),
    failed: t('agentReviewFailed')
  }
  return labels[status] || ''
}

export function agentReviewStatusTag(review, t) {
  if (!review || !review.status) return null
  const className =
    review.status === 'completed'
      ? 'bom-tag-add'
      : review.status === 'failed'
        ? 'bom-tag-delete'
        : 'bom-tag-modify'
  return h('span', { className: `bom-op-tag ${className}` }, agentReviewStatusLabel(review, t))
}

export function aiProfileStatusLabel(profile, t) {
  const status = profile && profile.status
  const labels = {
    requested: t('aiProfileRequested'),
    dispatched: t('aiProfileDispatched'),
    completed: t('aiProfileCompleted'),
    failed: t('aiProfileFailed')
  }
  return labels[status] || ''
}

export function aiProfileStatusTag(profile, t) {
  if (!profile || !profile.status) return null
  const className =
    profile.status === 'completed'
      ? 'bom-tag-add'
      : profile.status === 'failed'
        ? 'bom-tag-delete'
        : 'bom-tag-modify'
  return h('span', { className: `bom-op-tag ${className}` }, aiProfileStatusLabel(profile, t))
}

export function productProfileStatusLabel(profile, t) {
  const status = profile && profile.status
  if (!profile || !profile.id) {
    return t('productProfileNotGenerated')
  }
  const labels = {
    pending: t('productProfilePending'),
    confirmed: t('productProfileConfirmed'),
    active: t('productProfileActive'),
    archived: t('productProfileArchived'),
    failed: t('productProfileFailed')
  }
  return labels[status] || valueOrDash(status)
}

export function productProfileStatusTag(profile, t) {
  const status = profile && profile.status
  const className =
    !profile || !profile.id || status === 'pending' || status === 'archived'
      ? 'bom-tag-modify'
      : status === 'failed'
        ? 'bom-tag-delete'
        : 'bom-tag-add'
  return h('span', { className: `bom-op-tag ${className}` }, productProfileStatusLabel(profile, t))
}

export function agentReviewDecisionLabel(decision, t) {
  const labels = {
    agree_with_algorithm: t('agentDecisionAgree'),
    override_algorithm: t('agentDecisionOverride'),
    no_recommendation: t('agentDecisionNoRecommendation'),
    needs_human_review: t('agentDecisionNeedsHuman')
  }
  return labels[decision] || ''
}

export function agentReviewCandidateLabel(row, candidateKey) {
  if (!candidateKey) return ''
  const candidates = (row && row.topCandidates) || []
  const candidate = candidates.find((item) => item.candidateKey === candidateKey)
  if (!candidate) return candidateKey
  return [`#${candidate.rank}`, candidate.itemNumber || candidate.rootId || candidate.candidateKey].filter(Boolean).join(' ')
}

export function summarizeInline(text, length) {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  const maxLength = length || 90
  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
}

export function agentReviewCompact(row, t, onOpenAgentReview) {
  const review = row && row.agentReview
  if (!review || !review.status) return h('span', { className: 'bom-muted' }, '-')
  const recommendation =
    review.recommendedCandidateKey
      ? agentReviewCandidateLabel(row, review.recommendedCandidateKey)
      : review.decision === 'needs_human_review'
        ? t('agentReviewNeedsHuman')
        : ''
  const preview =
    summarizeInline(review.summary || review.errorMessage || ((review.openQuestions || []).slice(0, 2).join('；')), 110)
  return h(
    'div',
    { className: 'bom-agent-review-compact' },
    h(
      'div',
      { className: 'bom-agent-review-compact-head' },
      agentReviewStatusTag(review, t),
      review.decision ? h('span', { className: 'bom-muted' }, agentReviewDecisionLabel(review.decision, t)) : null
    ),
    recommendation ? h('div', { className: 'bom-code bom-agent-review-pick' }, recommendation) : null,
    preview ? h('div', { className: 'bom-agent-review-preview' }, preview) : null,
    h(
      'button',
      {
        type: 'button',
        className: 'xui-button xui-button-sm bom-agent-review-view',
        onClick: () => onOpenAgentReview && onOpenAgentReview(row)
      },
      t('viewAgentReview')
    )
  )
}

export function candidateList(row, candidates, onOpenCandidate) {
  return h(
    'div',
    { className: 'bom-candidate-list' },
    candidates.slice(0, 5).map((candidate) => {
      const agentRecommended = row.agentReview && row.agentReview.recommendedCandidateKey === candidate.candidateKey
      return h(
          'button',
          {
            type: 'button',
            className: candidate.detailAvailable ? 'bom-candidate-button' : 'bom-candidate-button muted',
            key: `${candidate.rootId}:${candidate.rank}`,
            onClick: () => onOpenCandidate && onOpenCandidate(row, candidate)
          },
          h('span', { className: 'bom-code' }, `#${candidate.rank} ${candidate.itemNumber || candidate.rootId}`),
          h(
            'span',
            { className: 'bom-candidate-score' },
            agentRecommended ? h('span', { className: 'bom-op-tag bom-tag-modify' }, 'AI') : null,
            h('span', { className: 'bom-muted' }, ` ${formatConfidence(candidate.score)}`)
          )
        )
    })
  )
}

export function confidenceBar(confidence) {
  const hasValue = typeof confidence === 'number'
  const value = hasValue ? confidence : 0
  const width = `${Math.max(0, Math.min(100, value * 100))}%`
  const low = value < 0.8
  return h(
    'div',
    { className: 'bom-confidence' },
    h('span', { className: 'bom-bar' }, h('span', { className: low ? 'low' : '', style: { width } })),
    h('span', { className: low ? 'bom-conf-low' : 'bom-good' }, hasValue ? value.toFixed(2) : '-')
  )
}

export function scoreFormulaCell(value, formula, t) {
  return h(
    'div',
    { className: 'bom-score-cell' },
    confidenceBar(value),
    formula
      ? h(
          'details',
          { className: 'bom-formula-inline' },
          h('summary', null, t('scoreFormula')),
          formulaPanel('', formula, t)
        )
      : null
  )
}

export function formulaPanel(title, formula, t) {
  if (!formula) return null
  const terms = formula.terms || []
  return h(
    'div',
    { className: 'bom-formula-panel' },
    title ? h('div', { className: 'bom-formula-title' }, title) : null,
    h(
      'div',
      { className: 'bom-formula-expression' },
      h('span', null, t('formulaExpression')),
      h('code', null, formula.expression || '-')
    ),
    h(
      'div',
      { className: 'bom-formula-result' },
      h('span', null, `${t('formulaValue')}: ${formatFormulaNumber(formula.value)}`),
      typeof formula.rawValue === 'number'
        ? h('span', { className: 'bom-muted' }, `${t('formulaRawValue')}: ${formatFormulaNumber(formula.rawValue)}`)
        : null
    ),
    terms.length
      ? h(
          'div',
          { className: 'bom-formula-terms' },
          terms.map((term, index) =>
            h(
              'div',
              { className: 'bom-formula-term', key: `${term.key || term.label || 'term'}:${index}` },
              h('span', { className: 'bom-formula-term-label' }, term.label || term.key || '-'),
              h('span', null, `${t('formulaValue')}: ${formatFormulaNumber(term.value)}`),
              typeof term.weight === 'number'
                ? h('span', null, `${t('formulaWeight')}: ${formatFormulaNumber(term.weight)}`)
                : null,
              typeof term.cappedValue === 'number'
                ? h('span', null, `${t('formulaCappedValue')}: ${formatFormulaNumber(term.cappedValue)}`)
                : null,
              typeof term.contribution === 'number'
                ? h(
                    'span',
                    { className: term.operator === 'subtract' ? 'bom-conf-low' : 'bom-good' },
                    `${t('formulaContribution')}: ${term.operator === 'subtract' ? '-' : '+'}${formatFormulaNumber(term.contribution)}`
                  )
                : null,
              term.description ? h('span', { className: 'bom-muted bom-formula-term-description' }, term.description) : null,
              formulaTermDetails(term)
            )
          )
        )
      : null
  )
}

export function formulaTermDetails(term) {
  const groups = Array.isArray(term && term.detailGroups)
    ? term.detailGroups.filter((group) => group && (group.count > 0 || (Array.isArray(group.items) && group.items.length)))
    : []
  if (!groups.length) return null

  return h(
    'div',
    { className: 'bom-formula-term-groups' },
    groups.map((group, groupIndex) =>
      h(
        'div',
        { className: 'bom-formula-term-group', key: `${group.label || 'group'}:${groupIndex}` },
        h(
          'div',
          { className: 'bom-formula-term-group-title' },
          h('span', null, group.label || '-'),
          h('span', { className: 'bom-muted' }, `${typeof group.count === 'number' ? group.count : group.items.length} 项`)
        ),
        Array.isArray(group.items) && group.items.length
          ? h(
              'ul',
              null,
              group.items.map((item, itemIndex) =>
                h('li', { key: `${item}:${itemIndex}` }, item || '-')
              )
            )
          : null
      )
    )
  )
}

export function formatFormulaNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-'
  const fixed = Math.abs(value) >= 10 ? value.toFixed(2) : value.toFixed(4)
  return fixed.replace(/\.?0+$/, '')
}

export function highlightText(text, tokens) {
  if (!tokens || !tokens.length) return text
  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'g')
  const parts = String(text).split(pattern)
  return parts.map((part, index) =>
    tokens.includes(part)
      ? h('mark', { key: `${part}:${index}`, className: 'bom-mark' }, part)
      : h(React.Fragment, { key: `${part}:${index}` }, part)
  )
}

export function formatConfidence(value) {
  return typeof value === 'number' ? value.toFixed(2) : '-'
}

export function resolveText(value, fallback, context) {
  if (typeof value === 'string') return value
  if (!isObject(value)) return fallback
  const locale = normalizeLocale(context && context.locale)
  return value[locale] || value.zh_Hans || value.en_US || value['en-US'] || fallback
}

export function buildDrafts(items) {
  return (items || []).reduce((result, row) => {
    result[row.id] = {
      afterCode: row.finalAfterCode || row.afterCode || row.beforeCode || '',
      quantity: row.finalQuantity || row.quantity || ''
    }
    return result
  }, {})
}

export function flattenMaterialTree(items, depth = 0, result = []) {
  const rows = result || []
  ;(items || []).forEach((row) => {
    rows.push({ row, depth: depth || 0 })
    flattenMaterialTree(row.children || [], (depth || 0) + 1, rows)
  })
  return rows
}

export function cleanMaterialDetail(row) {
  const detail = Object.assign({}, row)
  delete detail.children
  return detail
}

export function attachTechnicalDataToProductRows(products, attributes, differences) {
  const attrsByLine = groupTechnicalRowsByLine(attributes)
  const diffsByLine = groupTechnicalRowsByLine(differences)
  return (products || []).map((product, index) => {
    const lineNo = normalizeLineNo(product.lineNo || index + 1)
    const rowAttributes = product.technicalAttributes && product.technicalAttributes.length
      ? product.technicalAttributes
      : attrsByLine.get(lineNo) || []
    const rowDifferences = product.technicalDifferences && product.technicalDifferences.length
      ? product.technicalDifferences
      : diffsByLine.get(lineNo) || []
    if (rowAttributes === product.technicalAttributes && rowDifferences === product.technicalDifferences) {
      return product
    }
    return {
      ...product,
      technicalAttributes: rowAttributes,
      technicalDifferences: rowDifferences
    }
  })
}

export function groupTechnicalRowsByLine(rows) {
  return (rows || []).reduce((result, row) => {
    const lineNo = normalizeLineNo(row && row.lineNo)
    if (!lineNo) {
      return result
    }
    const list = result.get(lineNo) || []
    list.push(row)
    result.set(lineNo, list)
    return result
  }, new Map())
}

export function normalizeLineNo(value) {
  return value === undefined || value === null || value === '' ? '' : String(value).trim()
}

export function collectProductTechnicalAttributes(products) {
  return (products || []).flatMap((product) => product.technicalAttributes || [])
}

export function collectProductTechnicalDifferences(products) {
  const seen = new Set()
  const result = []
  ;(products || []).forEach((product) => {
    ;(product.technicalDifferences || []).forEach((difference) => {
      const key = difference.id || [difference.lineNo, difference.attributeKey, difference.differenceType, difference.remarkValue, difference.agreementValue].join('|')
      if (seen.has(key)) {
        return
      }
      seen.add(key)
      result.push(difference)
    })
  })
  return result
}

export function valueOrDash(value) {
  return value === undefined || value === null || value === '' ? '-' : value
}

export function clippedText(value) {
  const text = valueOrDash(value)
  return h('span', { className: 'bom-cell-clip', title: String(text) }, text)
}

export function expandableText(value, limit) {
  const text = String(valueOrDash(value))
  const maxLength = limit || 48
  if (text === '-' || text.length <= maxLength) {
    return h('span', { className: 'bom-cell-wrap', title: text }, text)
  }
  return h(
    'details',
    { className: 'bom-cell-details' },
    h('summary', { title: text }, `${text.slice(0, maxLength)}...`),
    h('div', { className: 'bom-cell-details-full' }, text)
  )
}

export function formatProtocolFeatures(value) {
  return Array.isArray(value) ? value.filter(Boolean).join(', ') : value
}

export function formatSourceDocumentLabel(doc) {
  const label = [doc && doc.role, doc && doc.name, doc && doc.pages ? `p.${doc.pages}` : null]
    .filter(Boolean)
    .join(' / ')
  return label || '-'
}

export function hasSourceDocumentFileRef(doc) {
  return Boolean(
    doc &&
      (doc.fileAssetId ||
        doc.fileId ||
        doc.storageFileId ||
        doc.url ||
        doc.fileUrl ||
        doc.previewUrl)
  )
}

export function sourceDocumentBusyKey(contract, doc, index) {
  return [
    'resolve_source_document_file',
    (contract && (contract.id || contract.contractNo)) || 'contract',
    (doc && (doc.fileAssetId || doc.fileId || doc.storageFileId || doc.name || doc.role)) || index || 0
  ].join(':')
}

export function normalizeSourceDocumentPayload(doc) {
  return compactObject({
    role: doc.role,
    name: doc.name,
    hash: doc.hash,
    pages: doc.pages,
    page: doc.page,
    sourceLocation: doc.sourceLocation,
    textDigest: doc.textDigest,
    evidenceText: doc.evidenceText,
    fileId: doc.fileId,
    fileAssetId: doc.fileAssetId,
    storageFileId: doc.storageFileId,
    url: doc.url,
    fileUrl: doc.fileUrl,
    previewUrl: doc.previewUrl,
    mimeType: doc.mimeType,
    size: doc.size
  })
}

export function compactObject(record) {
  const result = {}
  Object.keys(record || {}).forEach((key) => {
    const value = record[key]
    if (value !== undefined && value !== null && value !== '') {
      result[key] = value
    }
  })
  return result
}

export function formatDateTime(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString()
}

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

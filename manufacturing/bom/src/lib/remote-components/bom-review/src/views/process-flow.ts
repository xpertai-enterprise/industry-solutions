import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
const { valueOrDash } = fmt

const STAGE_KEYS = ['profile', 'agreement', 'contract', 'recall', 'difference', 'approval']

export function ProcessFlowView(props) {
  const t = props.t
  const data = props.data || {}
  const summary = data.summary || {}
  const meta = data.meta || {}
  const stages = normalizeStages(data.stages || data.items || [], t)
  const entityCards = data.entityCards || meta.entityCards || []
  const edges = data.edges || meta.edges || []
  const metrics = data.metrics || summary.metrics || {}
  const contractOptions = meta.contractOptions || []
  const selectedContract = meta.selectedContract || {}
  const generatedPbom = data.generatedPbom || meta.generatedPbom || null
  const canGenerate = summary.canGenerate === true
  const selectedContractId = summary.contractId || selectedContract.id || ''
  const selectedRunId = summary.runId || ''
  const isGenerating = props.busy === 'generate_contract_pbom:process'
  const metricChips = [
    {
      label: t('processProfileReadiness'),
      value: String(metrics.activeProfileCount || 0),
      tone: metrics.activeProfileCount ? 'green' : 'orange'
    },
    {
      label: t('processAgreementStatus'),
      value: String(metrics.referenceRequirementCount || 0),
      tone: metrics.referenceRequirementCount ? 'blue' : 'orange'
    },
    {
      label: t('processProductRows'),
      value: String(metrics.productCount || 0),
      tone: metrics.productCount ? 'blue' : ''
    },
    {
      label: t('processTechnicalPending'),
      value: String(metrics.pendingTechnicalDifferenceCount || 0),
      tone: metrics.pendingTechnicalDifferenceCount ? 'orange' : 'green'
    },
    {
      label: t('processAcceptedMatches'),
      value: `${metrics.acceptedMatchCount || 0}/${metrics.productCount || 0}`,
      tone: canGenerate ? 'green' : 'orange'
    },
    {
      label: t('processGeneratedPbom'),
      value: generatedPbom ? generatedPbom.pbomNo || t('generated') : t('notGenerated'),
      tone: generatedPbom ? 'green' : ''
    }
  ]

  return h(
    'div',
    { className: 'bom-stack bom-process' },
    h(
      'section',
      { className: 'bom-process-header' },
      h(
        'div',
        { className: 'bom-process-title-block' },
        h(
          'div',
          { className: 'bom-process-title-main' },
          h('div', { className: 'bom-title' }, t('processTitle')),
          h(ProcessMetricChips, { items: metricChips })
        ),
        h('div', { className: 'bom-subtitle' }, t('processSubtitle'))
      ),
      h(
        'div',
        { className: 'bom-process-controls' },
        h(
          'label',
          { className: 'bom-field-control bom-process-contract-select' },
          h('span', null, t('contractNo')),
          h(
            'select',
            {
              className: 'xui-input',
              value: selectedContractId,
              onChange: (event) => props.onSelectContract(event.target.value)
            },
            h('option', { value: '' }, contractOptions.length ? t('selectContract') : t('noContracts')),
            contractOptions.map((option) =>
              h('option', { key: option.id, value: option.id }, option.label || option.contractNo || option.id)
            )
          )
        ),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: props.onOpenContracts
          },
          t('viewContractData')
        ),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: props.onOpenMatches,
            disabled: !selectedContractId
          },
          t('viewBomMatches')
        ),
        h(
          'button',
          {
            className: 'xui-button xui-button-primary bom-blue',
            onClick: () =>
              props.onGenerate({
                contractId: selectedContractId,
                contractNo: summary.contractNo,
                runId: selectedRunId
              }),
            disabled: !canGenerate || isGenerating
          },
          isGenerating ? t('generatingPbom') : t('generatePbom')
        )
      )
    ),
    h(ProcessSwimlane, {
      stages,
      entityCards,
      edges,
      t,
      onOpenCard: props.onOpenCard
    })
  )
}

function ProcessMetricChips(props) {
  const items = props.items || []
  return h(
    'div',
    { className: 'bom-process-metric-chips' },
    items.map((item) =>
      h(
        'span',
        { key: item.label, className: `bom-process-metric-chip ${item.tone ? `tone-${item.tone}` : ''}` },
        h('span', { className: 'bom-process-metric-label' }, item.label),
        h('strong', { className: 'bom-process-metric-value' }, item.value)
      )
    )
  )
}

function ProcessSwimlane(props) {
  const canvasRef = React.useRef(null)
  const [layoutEdges, setLayoutEdges] = React.useState([])
  const [tooltip, setTooltip] = React.useState(null)
  const stages = props.stages
  const cardsByStage = groupCardsByStage(props.entityCards || [])

  function showTooltip(card, event) {
    const content = buildCardTooltip(card)
    if (!content) {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    setTooltip({
      content,
      x: event.clientX || rect.left + rect.width / 2,
      y: event.clientY || rect.top + 12
    })
  }

  function moveTooltip(event) {
    setTooltip((current) =>
      current
        ? {
            ...current,
            x: event.clientX,
            y: event.clientY
          }
        : current
    )
  }

  function hideTooltip() {
    setTooltip(null)
  }

  function showEdgeTooltip(edge, event) {
    const content = [edge.label, edge.tooltip].filter(Boolean).join('\n')
    if (!content) {
      return
    }
    setTooltip({
      content,
      x: event.clientX,
      y: event.clientY
    })
  }

  React.useLayoutEffect(() => {
    let frame = 0
    const measure = () => {
      const canvas = canvasRef.current
      if (!canvas) {
        return
      }
      const canvasRect = canvas.getBoundingClientRect()
      const nextEdges = (props.edges || [])
        .map((edge) => {
          const fromEl = canvas.querySelector(`[data-card-id="${escapeAttr(edge.from)}"]`)
          const toEl = canvas.querySelector(`[data-card-id="${escapeAttr(edge.to)}"]`)
          if (!fromEl || !toEl) {
            return null
          }
          const fromRect = fromEl.getBoundingClientRect()
          const toRect = toEl.getBoundingClientRect()
          const x1 = fromRect.right - canvasRect.left
          const y1 = fromRect.top - canvasRect.top + fromRect.height / 2
          const x2 = toRect.left - canvasRect.left
          const y2 = toRect.top - canvasRect.top + toRect.height / 2
          const midX = x1 + Math.max(28, (x2 - x1) / 2)
          const labelX = x1 + (x2 - x1) / 2
          const labelY = y1 + (y2 - y1) / 2 - 6
          return {
            ...edge,
            path: `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`,
            labelX,
            labelY
          }
        })
        .filter(Boolean)
      setLayoutEdges(nextEdges)
    }
    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(measure)
    }
    schedule()
    window.addEventListener('resize', schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
    }
  }, [props.entityCards, props.edges])

  return h(
    'section',
    { className: 'bom-process-swimlane-wrap' },
    h(
      'div',
      { className: 'bom-process-swimlane-canvas', ref: canvasRef },
      h(ProcessEdgeLayer, {
        edges: layoutEdges,
        onShowTooltip: showEdgeTooltip,
        onMoveTooltip: moveTooltip,
        onHideTooltip: hideTooltip
      }),
      tooltip ? h(ProcessTooltip, { tooltip }) : null,
      h(
        'div',
        { className: 'bom-process-stage-row' },
        stages.map((stage, index) =>
          h(
            'div',
            { className: `bom-process-stage-head ${stage.status || 'pending'}`, key: stage.key },
            h('div', { className: 'bom-process-stage-icon' }, h(ProcessStageIcon, { stage: stage.key })),
            h('div', { className: 'bom-process-stage-title' }, stage.title),
            h('div', { className: 'bom-process-stage-summary' }, stage.summary || stageStatusLabel(stage.status, props.t)),
            index < stages.length - 1 ? h('div', { className: 'bom-process-stage-arrow', 'aria-hidden': 'true' }, '') : null
          )
        )
      ),
      h(
        'div',
        { className: 'bom-process-lanes' },
        stages.map((stage) =>
          h(
            'div',
            { className: 'bom-process-lane', key: stage.key },
            (cardsByStage[stage.key] || []).length
              ? (cardsByStage[stage.key] || []).map((card) =>
                  h(ProcessEntityCard, {
                    key: card.id,
                    card,
                    t: props.t,
                    onOpenCard: props.onOpenCard,
                    onShowTooltip: showTooltip,
                    onMoveTooltip: moveTooltip,
                    onHideTooltip: hideTooltip
                  })
                )
              : h(
                  'div',
                  { className: 'bom-process-lane-empty' },
                  h('span', null, stageStatusLabel(stage.status, props.t))
                )
          )
        )
      )
    )
  )
}

function ProcessStageIcon(props) {
  const stage = props.stage
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '2.2',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true'
  }
  const icons = {
    profile: [
      h('path', { key: 'layer-top', d: 'M12 3 3 8l9 5 9-5-9-5Z' }),
      h('path', { key: 'layer-mid', d: 'm3 13 9 5 9-5' }),
      h('path', { key: 'layer-bottom', d: 'm3 18 9 5 9-5' })
    ],
    agreement: [
      h('path', { key: 'file', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z' }),
      h('path', { key: 'fold', d: 'M14 3v5h5' }),
      h('path', { key: 'line-1', d: 'M8 13h8' }),
      h('path', { key: 'line-2', d: 'M8 17h6' })
    ],
    contract: [
      h('path', { key: 'file', d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z' }),
      h('path', { key: 'fold', d: 'M14 3v5h5' }),
      h('path', { key: 'check', d: 'm8.5 15 2.2 2.2L16 12' })
    ],
    recall: [
      h('circle', { key: 'circle', cx: '10.5', cy: '10.5', r: '5.5' }),
      h('path', { key: 'handle', d: 'm15 15 5 5' }),
      h('path', { key: 'spark', d: 'M10.5 7.5v6M7.5 10.5h6' })
    ],
    difference: [
      h('path', { key: 'triangle', d: 'M12 3 2.5 20h19L12 3Z' }),
      h('path', { key: 'line', d: 'M12 9v5' }),
      h('path', { key: 'dot', d: 'M12 17h.01' })
    ],
    approval: [
      h('path', { key: 'tree-a', d: 'M12 4v5' }),
      h('path', { key: 'tree-b', d: 'M7 14v-2a3 3 0 0 1 3-3h4a3 3 0 0 1 3 3v2' }),
      h('rect', { key: 'root', x: '9', y: '2', width: '6', height: '4', rx: '1' }),
      h('rect', { key: 'left', x: '4', y: '14', width: '6', height: '5', rx: '1' }),
      h('rect', { key: 'right', x: '14', y: '14', width: '6', height: '5', rx: '1' }),
      h('path', { key: 'check', d: 'm8 16.5 1.1 1.1L11 15.5' })
    ]
  }
  return h('svg', common, icons[stage] || icons.contract)
}

function ProcessTooltip(props) {
  const tooltip = props.tooltip || {}
  return h(
    'div',
    {
      className: 'bom-process-tooltip',
      style: {
        left: `${tooltip.x || 0}px`,
        top: `${tooltip.y || 0}px`
      },
      role: 'tooltip'
    },
    String(tooltip.content || '')
  )
}

function ProcessEdgeLayer(props) {
  return h(
    'svg',
    { className: 'bom-process-edge-layer', 'aria-hidden': 'true' },
    h(
      'defs',
      null,
      h(
        'marker',
        {
          id: 'bom-process-arrow-head',
          markerWidth: '8',
          markerHeight: '8',
          refX: '7',
          refY: '4',
          orient: 'auto',
          markerUnits: 'strokeWidth'
        },
        h('path', { d: 'M 0 0 L 8 4 L 0 8 z' })
      )
    ),
    (props.edges || []).map((edge) =>
      h(
        'g',
        { key: edge.id, className: `bom-process-edge ${edge.tone || ''}` },
        h('path', { d: edge.path, markerEnd: 'url(#bom-process-arrow-head)' }),
        h('path', {
          className: 'bom-process-edge-hit',
          d: edge.path,
          onMouseEnter: (event) => props.onShowTooltip && props.onShowTooltip(edge, event),
          onMouseMove: (event) => props.onMoveTooltip && props.onMoveTooltip(event),
          onMouseLeave: () => props.onHideTooltip && props.onHideTooltip()
        })
      )
    )
  )
}

function ProcessEntityCard(props) {
  const card = props.card || {}
  const warnings = card.warnings || []
  return h(
    'button',
    {
      type: 'button',
      className: `bom-process-entity-card tone-${card.tone || 'gray'} ${card.selected ? 'selected' : ''}`,
      'data-card-id': card.id,
      onClick: () => props.onOpenCard && props.onOpenCard(card),
      onMouseEnter: (event) => props.onShowTooltip && props.onShowTooltip(card, event),
      onMouseMove: (event) => props.onMoveTooltip && props.onMoveTooltip(event),
      onMouseLeave: () => props.onHideTooltip && props.onHideTooltip(),
      onFocus: (event) => props.onShowTooltip && props.onShowTooltip(card, event),
      onBlur: () => props.onHideTooltip && props.onHideTooltip()
    },
    h(
      'div',
      { className: 'bom-process-entity-head' },
      h(
        'div',
        { className: 'bom-process-entity-main' },
        h('div', { className: 'bom-process-entity-title' }, card.title || '-'),
        h('div', { className: 'bom-process-entity-subtitle' }, card.subtitle || card.entity || '-')
      ),
      h('span', { className: `bom-process-status ${statusClass(card.status)}` }, card.statusLabel || card.status || '-')
    ),
    h('div', { className: 'bom-process-entity-name' }, truncate(card.entity || '-', 54)),
    warnings.length
      ? h('div', { className: 'bom-process-entity-warning-dot', 'aria-label': warnings.join('\n') }, '!')
      : null
  )
}

function buildCardTooltip(card) {
  const lines = [
    card.title,
    card.subtitle,
    card.entity ? `entity: ${card.entity}` : '',
    card.statusLabel || card.status ? `status: ${card.statusLabel || card.status}` : '',
    card.lineNo ? `lineNo: ${card.lineNo}` : '',
    card.contractId ? `contractId: ${card.contractId}` : '',
    card.contractNo ? `contractNo: ${card.contractNo}` : '',
    card.runId ? `runId: ${card.runId}` : '',
    card.matchId ? `sourceMatchId: ${card.matchId}` : '',
    card.candidateKey ? `candidateKey: ${card.candidateKey}` : '',
    card.rootId ? `rootId: ${card.rootId}` : '',
    ...(card.fields || []).map((item) => `${item.label}: ${valueOrDash(item.value)}`),
    ...(card.badges || []).map((badge) => `entity tag: ${badge}`),
    ...(card.warnings || []).map((warning) => `blocker: ${warning}`)
  ]
  return lines.filter(Boolean).join('\n')
}

function normalizeStages(stages, t) {
  const byKey = new Map((stages || []).map((stage) => [stage.key, stage]))
  return STAGE_KEYS.map((key) => {
    const stage = byKey.get(key)
    return (
      stage || {
        key,
        title: processStageTitle(key, t),
        status: 'pending',
        summary: stageStatusLabel('pending', t)
      }
    )
  })
}

function groupCardsByStage(cards) {
  return (cards || []).reduce((groups, card) => {
    const key = STAGE_KEYS.includes(card.stage) ? card.stage : 'contract'
    groups[key] = groups[key] || []
    groups[key].push(card)
    return groups
  }, {})
}

function stageStatusLabel(status, t) {
  if (status === 'done') return t('processStageDone')
  if (status === 'active') return t('processStageActive')
  if (status === 'blocked') return t('processStageBlocked')
  return t('processStagePending')
}

function statusClass(status) {
  if (status === 'ready' || status === 'generated' || status === 'accepted' || status === 'active') return 'done'
  if (status === 'blocked' || status === 'missing' || status === 'failed') return 'blocked'
  if (status === 'pending') return 'pending'
  return 'active'
}

function processStageTitle(stage, t) {
  const labels = {
    profile: t('processStageProfile'),
    agreement: t('processStageAgreement'),
    contract: t('processStageContract'),
    recall: t('processStageRecall'),
    difference: t('processStageDifference'),
    approval: t('processStageApproval'),
    parse: t('processStageContract'),
    technical: t('processStageDifference'),
    match: t('processStageRecall'),
    review: t('processStageDifference'),
    pbom: t('processStageApproval')
  }
  return labels[stage] || stage || '-'
}

function escapeAttr(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function truncate(value, maxLength) {
  const text = String(value || '')
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}...` : text
}

import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
const { valueOrDash, formatConfidence } = fmt

export const EMPTY_MATERIAL_MERGE_DRAFT = {
  standardMaterialMasterId: '',
  standardMaterialNo: '',
  materialName: '',
  mergeMaterialMasterIds: [],
  mergeMaterialNos: [],
  category: '',
  specification: '',
  unit: '',
  aliasesText: '',
  keywordsText: '',
  reviewComment: '',
  selectedCandidateKey: '',
  defaultMergeCandidates: true,
  source: null
}

export function createMaterialMergeDraft(input?) {
  const source = input || {}
  const candidates = Array.isArray(source.candidates) ? source.candidates : []
  const hasSelectedCandidate = Object.prototype.hasOwnProperty.call(source, 'selectedCandidate')
  const selectedCandidate = hasSelectedCandidate ? source.selectedCandidate || {} : source.selectedCandidate || firstCandidate(candidates) || source.item || {}
  const standard = standardIdentity(selectedCandidate)
  const item = source.item || {}
  const standardId = standard.materialMasterId || item.id || ''
  const standardNo = standard.materialNo || item.materialNo || ''
  const defaultMergeCandidates = source.defaultMergeCandidates !== false
  const mergeIdentity = defaultMergeCandidates ? buildMergeIdentity(candidates, standardId, standardNo) : emptyMergeIdentity()
  return Object.assign({}, EMPTY_MATERIAL_MERGE_DRAFT, {
    standardMaterialMasterId: standardId,
    standardMaterialNo: standardNo,
    materialName: standard.materialName || item.materialName || '',
    mergeMaterialMasterIds: mergeIdentity.materialMasterIds,
    mergeMaterialNos: mergeIdentity.materialNos,
    category: selectedCandidate.category || item.category || '',
    specification: selectedCandidate.specification || item.specification || '',
    unit: selectedCandidate.unit || item.unit || '',
    aliasesText: Array.isArray(item.aliases) ? item.aliases.join('\n') : '',
    keywordsText: Array.isArray(item.keywords) ? item.keywords.join('\n') : '',
    reviewComment: source.reviewComment || '',
    selectedCandidateKey: selectedCandidate.candidateKey || '',
    defaultMergeCandidates,
    source: source.source || null
  })
}

export function applyMaterialCandidateToMergeDraft(draft, candidate, candidates) {
  const current = draft || EMPTY_MATERIAL_MERGE_DRAFT
  const standard = standardIdentity(candidate || {})
  const standardId = standard.materialMasterId || ''
  const standardNo = standard.materialNo || ''
  const mergeIdentity =
    current.defaultMergeCandidates === false
      ? {
          materialMasterIds: uniqueStrings(current.mergeMaterialMasterIds || []).filter((id) => id !== standardId),
          materialNos: uniqueStrings(current.mergeMaterialNos || []).filter((no) => no !== standardNo)
        }
      : buildMergeIdentity(candidates || [], standardId, standardNo)
  return Object.assign({}, current, {
    standardMaterialMasterId: standardId,
    standardMaterialNo: standardNo,
    materialName: standard.materialName || current.materialName || '',
    category: candidate?.category || current.category || '',
    specification: candidate?.specification || current.specification || '',
    unit: candidate?.unit || current.unit || '',
    mergeMaterialMasterIds: mergeIdentity.materialMasterIds,
    mergeMaterialNos: mergeIdentity.materialNos,
    selectedCandidateKey: candidate?.candidateKey || current.selectedCandidateKey || '',
    source: Object.assign({}, current.source || {}, {
      candidateKey: candidate?.candidateKey || current.source?.candidateKey
    })
  })
}

export function materialMergePayloadFromDraft(draft) {
  const current = draft || EMPTY_MATERIAL_MERGE_DRAFT
  return {
    standardMaterialMasterId: normalizeOptionalString(current.standardMaterialMasterId),
    standardMaterialNo: normalizeOptionalString(current.standardMaterialNo),
    mergeMaterialMasterIds: uniqueStrings(current.mergeMaterialMasterIds || []),
    mergeMaterialNos: uniqueStrings(current.mergeMaterialNos || []),
    profilePatch: {
      materialName: normalizeOptionalString(current.materialName),
      category: normalizeOptionalString(current.category),
      specification: normalizeOptionalString(current.specification),
      unit: normalizeOptionalString(current.unit),
      aliases: splitMaterialMergeList(current.aliasesText),
      keywords: splitMaterialMergeList(current.keywordsText)
    },
    source: current.source || undefined,
    reviewComment: normalizeOptionalString(current.reviewComment)
  }
}

export function splitMaterialMergeList(value) {
  return uniqueStrings(
    String(value || '')
      .split(/[\n,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  )
}

export function MaterialMasterMergeDialog(props) {
  const t = props.t
  const draft = props.draft || EMPTY_MATERIAL_MERGE_DRAFT
  const candidates = Array.isArray(props.candidates) ? props.candidates : []
  const [standardSearchText, setStandardSearchText] = React.useState('')
  const [standardSearchBusy, setStandardSearchBusy] = React.useState(false)
  const [standardSearchResults, setStandardSearchResults] = React.useState([])
  const [dialogError, setDialogError] = React.useState('')

  function updateDraft(patch) {
    props.onChange && props.onChange(Object.assign({}, draft, patch))
  }

  function useCandidate(candidate) {
    setDialogError('')
    props.onChange && props.onChange(applyMaterialCandidateToMergeDraft(draft, candidate, candidates))
  }

  async function searchStandardMaterials(event?) {
    event && event.preventDefault()
    if (!props.onSearchStandardMaterials) return
    setDialogError('')
    setStandardSearchBusy(true)
    try {
      const results = await props.onSearchStandardMaterials(standardSearchText)
      setStandardSearchResults(Array.isArray(results) ? results : [])
    } catch (error) {
      setDialogError(error?.message || t('actionFailed'))
    } finally {
      setStandardSearchBusy(false)
    }
  }

  function submitMerge(event) {
    event.preventDefault()
    if (!normalizeOptionalString(draft.standardMaterialMasterId) && !normalizeOptionalString(draft.standardMaterialNo)) {
      setDialogError(t('selectStandardMaterialRequired'))
      return
    }
    props.onSubmit && props.onSubmit(event)
  }

  function toggleMergeCandidate(candidate, checked) {
    const id = candidate.materialMasterId || ''
    const no = sourceMaterialNo(candidate) || candidate.materialNo || ''
    const ids = new Set(draft.mergeMaterialMasterIds || [])
    const nos = new Set(draft.mergeMaterialNos || [])
    if (checked) {
      if (id) ids.add(id)
      if (no) nos.add(no)
    } else {
      if (id) ids.delete(id)
      if (no) nos.delete(no)
    }
    updateDraft({
      mergeMaterialMasterIds: [...ids],
      mergeMaterialNos: [...nos]
    })
  }

  function fieldInput(key, label, inputProps?) {
    return h(
      'label',
      { className: 'bom-field-control' },
      label,
      h(
        'input',
        Object.assign(
          {
            className: 'xui-input',
            value: draft[key] || '',
            onChange: (event) => updateDraft({ [key]: event.target.value })
          },
          inputProps || {}
        )
      )
    )
  }

  function textArea(key, label, options?) {
    return h(
      'label',
      { className: ['bom-field-control', options?.className].filter(Boolean).join(' ') },
      label,
      h('textarea', {
        className: ['xui-input bom-material-master-textarea', options?.inputClassName].filter(Boolean).join(' '),
        value: draft[key] || '',
        rows: options?.rows,
        placeholder: options?.placeholder,
        onChange: (event) => updateDraft({ [key]: event.target.value })
      })
    )
  }

  function mergeMaterialNoChips() {
    const values = uniqueStrings(draft.mergeMaterialNos || [])
    if (!values.length) {
      return h('div', { className: 'bom-material-merge-empty' }, t('mergeMaterialNosEmpty'))
    }
    return h(
      'div',
      { className: 'bom-material-merge-chip-list' },
      values.slice(0, 12).map((value) => h('span', { className: 'bom-chip bom-chip-muted bom-material-merge-chip', key: value }, value)),
      values.length > 12 ? h('span', { className: 'bom-chip bom-chip-muted' }, `+${values.length - 12}`) : null
    )
  }

  return h(
    'div',
    { className: 'bom-detail-overlay bom-profile-manual-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'section',
      {
        className: 'bom-profile-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('confirmMaterialMerge')
      },
      h(
        'div',
        {
          className: 'bom-material-master-form'
        },
        h(
          'div',
          { className: 'bom-detail-head bom-profile-dialog-head' },
          h(
            'div',
            null,
            h('div', { className: 'bom-card-title' }, t('confirmMaterialMerge')),
            h('div', { className: 'bom-muted' }, props.subtitle || t('materialMergeDialogHint'))
          ),
          h('button', { type: 'button', className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
        ),
        h(
          'div',
          { className: 'bom-profile-dialog-body' },
          candidates.length
            ? h(
                'section',
                { className: 'bom-card bom-profile-dialog-section' },
                h('div', { className: 'bom-card-title' }, t('candidateMaterials')),
                h(
                  'div',
                  { className: 'bom-material-merge-candidates' },
                  candidates.map((candidate) =>
                    h(MaterialMergeCandidateCard, {
                      key: candidate.candidateKey || candidate.materialMasterId || candidate.materialNo,
                      candidate,
                      draft,
                      t,
                      busy: props.busy,
                      onUseCandidate: useCandidate,
                      onToggleMerge: toggleMergeCandidate
                    })
                  )
                )
              )
            : null,
          props.onSearchStandardMaterials
            ? h(
                'section',
                { className: 'bom-card bom-profile-dialog-section' },
                h('div', { className: 'bom-card-title' }, t('searchStandardMaterialMasters')),
                h(
                  'div',
                  { className: 'bom-profile-dialog-section-body' },
                  h(
                    'div',
                    { className: 'bom-material-standard-search' },
                    h('input', {
                      className: 'xui-input',
                      value: standardSearchText,
                      placeholder: t('searchStandardMaterialMastersPlaceholder'),
                      disabled: Boolean(props.busy) || standardSearchBusy,
                      onChange: (event) => setStandardSearchText(event.target.value),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter') {
                          searchStandardMaterials(event)
                        }
                      }
                    }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'xui-button',
                        onClick: searchStandardMaterials,
                        disabled: Boolean(props.busy) || standardSearchBusy
                      },
                      standardSearchBusy ? t('loading') : t('search')
                    )
                  ),
                  standardSearchResults.length
                    ? h(
                        'div',
                        { className: 'bom-material-standard-results' },
                        standardSearchResults.map((material) =>
                          h(StandardMaterialSearchResult, {
                            key: material.id || material.materialNo,
                            material,
                            t,
                            busy: props.busy,
                            onUseMaterial: (selectedMaterial) => useCandidate(materialMasterToCandidate(selectedMaterial))
                          })
                        )
                      )
                    : h('div', { className: 'bom-material-merge-empty' }, t('noStandardMaterialOptions'))
                )
              )
            : null,
          dialogError ? h('div', { className: 'bom-alert bom-alert-error' }, dialogError) : null,
          h(
            'section',
            { className: 'bom-card bom-profile-dialog-section' },
            h('div', { className: 'bom-card-title' }, t('standardMaterial')),
            h(
              'div',
              { className: 'bom-profile-dialog-section-body' },
              h(
                'div',
                { className: 'bom-material-master-grid bom-profile-dialog-grid' },
                fieldInput('standardMaterialMasterId', t('materialId')),
                fieldInput('standardMaterialNo', t('materialNo')),
                fieldInput('materialName', t('materialName')),
                fieldInput('category', t('category')),
                fieldInput('specification', t('specification')),
                fieldInput('unit', t('unit'))
              )
            )
          ),
          h(
            'section',
            { className: 'bom-card bom-profile-dialog-section' },
            h('div', { className: 'bom-card-title' }, t('mergeMaterials')),
            h(
              'div',
              { className: 'bom-profile-dialog-section-body' },
              h(
                'div',
                { className: 'bom-material-merge-layout' },
                h(
                  'div',
                  { className: 'bom-material-merge-pane bom-material-merge-list-pane' },
                  h(
                    'div',
                    { className: 'bom-material-merge-pane-head' },
                    h('div', null, h('strong', null, t('mergeMaterialNosTitle')), h('span', { className: 'bom-muted' }, t('mergeMaterialNosHelp'))),
                    h('span', { className: 'bom-chip' }, t('mergeSelectedCount', { count: uniqueStrings(draft.mergeMaterialNos || []).length }))
                  ),
                  mergeMaterialNoChips()
                ),
                h(
                  'div',
                  { className: 'bom-material-merge-pane bom-material-merge-profile-pane' },
                  h(
                    'div',
                    { className: 'bom-material-merge-pane-head' },
                    h('div', null, h('strong', null, t('mergeStandardInfoTitle')), h('span', { className: 'bom-muted' }, t('mergeStandardInfoHelp')))
                  ),
                  h(
                    'div',
                    { className: 'bom-material-merge-profile-fields' },
                    textArea('aliasesText', t('mergeAliases'), {
                      className: 'bom-material-merge-field',
                      rows: 2,
                      placeholder: t('mergeAliasesPlaceholder')
                    }),
                    textArea('keywordsText', t('mergeKeywords'), {
                      className: 'bom-material-merge-field',
                      rows: 2,
                      placeholder: t('mergeKeywordsPlaceholder')
                    }),
                    textArea('reviewComment', t('mergeReviewComment'), {
                      className: 'bom-material-merge-field bom-material-merge-field-wide',
                      rows: 2,
                      placeholder: t('mergeReviewCommentPlaceholder')
                    })
                  )
                )
              )
            )
          )
        ),
        h(
          'div',
          { className: 'bom-dialog-actions bom-material-master-actions' },
          h('button', { type: 'button', className: 'xui-button', onClick: props.onClose, disabled: Boolean(props.busy) }, t('cancel')),
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button bom-profile-submit-button',
              disabled: Boolean(props.busy),
              onClick: submitMerge
            },
            props.busy === 'confirm_material_master_merge' ? t('saving') : t('confirmMaterialMerge')
          )
        )
      )
    )
  )
}

function StandardMaterialSearchResult(props) {
  const material = props.material || {}
  const t = props.t
  return h(
    'article',
    { className: 'bom-material-standard-result' },
    h(
      'div',
      { className: 'bom-material-standard-result-main' },
      h('div', { className: 'bom-code' }, valueOrDash(material.materialNo)),
      h('div', null, valueOrDash(material.materialName)),
      h(
        'div',
        { className: 'bom-material-merge-candidate-meta' },
        h('span', null, `${t('category')}: ${valueOrDash(material.category)}`),
        h('span', null, `${t('specification')}: ${valueOrDash(material.specification)}`)
      )
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'xui-button bom-material-merge-standard-button',
        disabled: Boolean(props.busy),
        onClick: () => props.onUseMaterial && props.onUseMaterial(material)
      },
      t('useAsStandardMaterial')
    )
  )
}

function MaterialMergeCandidateCard(props) {
  const candidate = props.candidate || {}
  const draft = props.draft || {}
  const t = props.t
  const standard = standardIdentity(candidate)
  const isStandard =
    Boolean(standard.materialMasterId && standard.materialMasterId === draft.standardMaterialMasterId) ||
    Boolean(standard.materialNo && standard.materialNo === draft.standardMaterialNo)
  const mergeId = candidate.materialMasterId || ''
  const mergeNo = sourceMaterialNo(candidate) || candidate.materialNo || ''
  const isMerged =
    Boolean(mergeId && (draft.mergeMaterialMasterIds || []).includes(mergeId)) ||
    Boolean(mergeNo && (draft.mergeMaterialNos || []).includes(mergeNo))

  return h(
    'article',
    { className: isStandard ? 'bom-material-merge-candidate selected' : 'bom-material-merge-candidate' },
    h(
      'div',
      { className: 'bom-material-merge-candidate-main' },
      h(
        'div',
        { className: 'bom-material-merge-candidate-title' },
        h('span', { className: 'bom-code' }, `#${candidate.rank || '-'} ${valueOrDash(candidate.materialNo)}`)
      ),
      h('div', { className: 'bom-muted' }, valueOrDash(candidate.materialName)),
      h(
        'div',
        { className: 'bom-material-merge-candidate-meta' },
        candidate.recommendationType
          ? h(
              'span',
              { className: 'bom-chip bom-chip-muted bom-material-merge-recommendation-chip' },
              t(`agentRecommendationType_${candidate.recommendationType}`)
            )
          : null,
        h('span', null, `${t('similarity')}: ${formatConfidence(candidate.score)}`),
        h('span', null, `${t('matchConfidence')}: ${formatConfidence(candidate.confidence)}`),
        candidate.standardResolutionMethod
          ? h('span', null, `${t('standardResolution')}: ${candidate.standardResolutionMethod}`)
          : null
      ),
      candidate.reason
        ? h(
            'div',
            { className: 'bom-material-merge-candidate-reason' },
            h('strong', null, `${t('agentRecommendationReason')}: `),
            candidate.reason
          )
        : null
    ),
    h(
      'div',
      { className: 'bom-material-merge-candidate-actions' },
      isStandard
        ? h(
            'span',
            {
              className: 'bom-material-merge-standard-icon',
              title: t('standardMaterial'),
              'aria-label': t('standardMaterial')
            },
            h(
              'svg',
              { viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
              h('path', { d: 'M12 3.4 14.7 8.9 20.8 9.8 16.4 14.1 17.4 20.2 12 17.3 6.6 20.2 7.6 14.1 3.2 9.8 9.3 8.9 12 3.4Z' })
            )
          )
        : h(
            'button',
            {
              type: 'button',
              className: 'xui-button bom-material-merge-standard-button',
              onClick: () => props.onUseCandidate && props.onUseCandidate(candidate),
              disabled: Boolean(props.busy)
            },
            t('useAsStandardMaterial')
          ),
      h(
        'label',
        { className: 'bom-field-inline bom-material-merge-checkbox' },
        h('input', {
          type: 'checkbox',
          checked: isMerged,
          disabled: Boolean(props.busy) || isStandard,
          onChange: (event) => props.onToggleMerge && props.onToggleMerge(candidate, Boolean(event.target.checked))
        }),
        h('span', null, t('includeInMerge'))
      )
    )
  )
}

function firstCandidate(candidates) {
  return candidates.find((candidate) => candidate && candidate.materialMasterId) || candidates[0]
}

function standardIdentity(candidate) {
  return {
    materialMasterId: candidate.standardMaterialMasterId || candidate.materialMasterId || '',
    materialNo: candidate.standardMaterialNo || candidate.materialNo || '',
    materialName: candidate.standardMaterialName || candidate.materialName || ''
  }
}

function sourceMaterialNo(candidate) {
  return candidate.sourceMaterialNo && candidate.sourceMaterialNo !== candidate.standardMaterialNo
    ? candidate.sourceMaterialNo
    : candidate.materialNo
}

function buildMergeIdentity(candidates, standardId, standardNo) {
  const materialMasterIds = []
  const materialNos = []
  ;(candidates || []).forEach((candidate) => {
    const id = candidate.materialMasterId || ''
    const no = sourceMaterialNo(candidate) || candidate.materialNo || ''
    if (id && id !== standardId) {
      materialMasterIds.push(id)
    }
    if (no && no !== standardNo) {
      materialNos.push(no)
    }
  })
  return {
    materialMasterIds: uniqueStrings(materialMasterIds),
    materialNos: uniqueStrings(materialNos)
  }
}

function emptyMergeIdentity() {
  return {
    materialMasterIds: [],
    materialNos: []
  }
}

function materialMasterToCandidate(material) {
  return {
    materialMasterId: material?.id || material?.materialMasterId || '',
    materialNo: material?.materialNo || '',
    materialName: material?.materialName || '',
    category: material?.category || '',
    specification: material?.specification || '',
    unit: material?.unit || ''
  }
}

function uniqueStrings(values) {
  return [...new Set((values || []).map((item) => normalizeOptionalString(item)).filter(Boolean))]
}

function normalizeOptionalString(value) {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

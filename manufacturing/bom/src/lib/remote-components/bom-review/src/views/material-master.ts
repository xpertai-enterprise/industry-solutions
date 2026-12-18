import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
import {
  EMPTY_MATERIAL_MERGE_DRAFT,
  MaterialMasterMergeDialog,
  createMaterialMergeDraft,
  materialMergePayloadFromDraft,
  splitMaterialMergeList
} from '../lib/material-master-merge-dialog'
const { valueOrDash, formatDateTime } = fmt

const EMPTY_DRAFT = {
  materialId: '',
  materialNo: '',
  materialName: '',
  specification: '',
  category: '',
  unit: '',
  status: 'active',
  aliasesText: '',
  keywordsText: '',
  description: '',
  sourceNote: ''
}

export function MaterialMasterView(props) {
  const t = props.t
  const data = props.data || {}
  const items = data.items || []
  const summary = data.summary || {}
  const meta = data.meta || {}
  const knowledgebaseOptions = meta.knowledgebaseOptions || []
  const page = summary.page || 1
  const pageSize = 20
  const total = data.total || items.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const [draft, setDraft] = React.useState(EMPTY_DRAFT)
  const [search, setSearch] = React.useState('')
  const [standardOnly, setStandardOnly] = React.useState(false)
  const [knowledgebaseId, setKnowledgebaseId] = React.useState((knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || '')
  const [materialDialogOpen, setMaterialDialogOpen] = React.useState(false)
  const [mergeDialogOpen, setMergeDialogOpen] = React.useState(false)
  const [indexDialogOpen, setIndexDialogOpen] = React.useState(false)
  const [mergeDraft, setMergeDraft] = React.useState(EMPTY_MATERIAL_MERGE_DRAFT)
  const [mergeCandidates, setMergeCandidates] = React.useState([])
  const processedSimilarityRequestRef = React.useRef('')

  React.useEffect(() => {
    if (knowledgebaseId || !knowledgebaseOptions.length) {
      return
    }
    setKnowledgebaseId(knowledgebaseOptions[0].id || '')
  }, [knowledgebaseId, knowledgebaseOptions])

  function updateDraft(key, value) {
    setDraft((current) => Object.assign({}, current, { [key]: value }))
  }

  function resetDraft() {
    setDraft(EMPTY_DRAFT)
  }

  function openAddMaterialDialog() {
    resetDraft()
    setMaterialDialogOpen(true)
  }

  function closeMaterialDialog() {
    setMaterialDialogOpen(false)
  }

  function openIndexDialog() {
    setIndexDialogOpen(true)
  }

  function closeIndexDialog() {
    setIndexDialogOpen(false)
  }

  function editMaterial(item) {
    setDraft({
      materialId: item.id || '',
      materialNo: item.materialNo || '',
      materialName: item.materialName || '',
      specification: item.specification || '',
      category: item.category || '',
      unit: item.unit || '',
      status: item.status || 'active',
      aliasesText: (item.aliases || []).join('\n'),
      keywordsText: (item.keywords || []).join('\n'),
      description: item.description || '',
      sourceNote: item.sourceNote || ''
    })
    setMaterialDialogOpen(true)
  }

  function openMergeDialog(item) {
    const candidates = items.map((material, index) => materialMasterToMergeCandidate(material, index + 1))
    const selectedCandidate = item ? materialMasterToMergeCandidate(item, candidates.findIndex((candidate) => candidate.materialMasterId === item.id) + 1 || 1) : null
    setMergeCandidates(candidates)
    setMergeDraft(
      createMaterialMergeDraft({
        item: item || {},
        candidates,
        selectedCandidate,
        defaultMergeCandidates: false
      })
    )
    setMergeDialogOpen(true)
  }

  function openSimilarityMergeDialog(request) {
    const sourceMaterial = (request && request.sourceMaterial) || {}
    const sourceCandidate = materialMasterToMergeCandidate(sourceMaterial, 1)
    const reviewComment = [
      t('aiSimilarMaterialMergeReviewComment'),
      request && request.summary ? request.summary : '',
      request && Array.isArray(request.openQuestions) && request.openQuestions.length
        ? request.openQuestions.join('\n')
        : ''
    ].filter(Boolean).join('\n')
    const similarCandidates = Array.isArray(request && request.candidates)
      ? request.candidates
          .filter((candidate) => !sameMaterialIdentity(candidate, sourceMaterial))
          .map((candidate, index) => materialMasterToMergeCandidate(candidate, index + 2))
      : []
    const candidates = [sourceCandidate, ...similarCandidates]
    setMergeCandidates(candidates)
    setMergeDraft(
      createMaterialMergeDraft({
        item: sourceMaterial,
        candidates,
        selectedCandidate: sourceCandidate,
        defaultMergeCandidates: request && request.defaultMergeCandidates === true,
        reviewComment,
        source: {
          candidateKey: sourceCandidate.candidateKey,
          reviewComment
        }
      })
    )
    setMergeDialogOpen(true)
  }

  React.useEffect(() => {
    const request = props.similarityMergeRequest
    if (!request || !request.sourceMaterial) {
      return
    }
    const requestId = request.requestId || `${request.sourceMaterial.id || request.sourceMaterial.materialNo || ''}:${request.clientMessageId || ''}`
    if (requestId && processedSimilarityRequestRef.current === requestId) {
      return
    }
    processedSimilarityRequestRef.current = requestId
    openSimilarityMergeDialog(request)
    props.onSimilarityMergeRequestHandled && props.onSimilarityMergeRequestHandled(request)
  }, [props.similarityMergeRequest])

  function closeMergeDialog() {
    setMergeDialogOpen(false)
    setMergeCandidates([])
  }

  function submitDraft(event) {
    event.preventDefault()
    props.onSave &&
      props.onSave({
        materialId: draft.materialId || undefined,
        materialNo: draft.materialNo,
        materialName: draft.materialName,
        specification: draft.specification,
        category: draft.category,
        unit: draft.unit,
        status: draft.status,
        aliases: splitMaterialMergeList(draft.aliasesText),
        keywords: splitMaterialMergeList(draft.keywordsText),
        description: draft.description,
        sourceNote: draft.sourceNote
      })
  }

  function submitReindex() {
    props.onReindexKnowledgebase &&
      props.onReindexKnowledgebase({
        knowledgebaseIds: knowledgebaseId ? [knowledgebaseId] : []
      })
  }

  async function submitMerge(event) {
    event.preventDefault()
    const success = props.onConfirmMerge && (await props.onConfirmMerge(materialMergePayloadFromDraft(mergeDraft)))
    if (success !== false) {
      closeMergeDialog()
    }
  }

  return h(
    'div',
    { className: 'bom-stack bom-material-master' },
    h(
      'div',
      { className: 'bom-page-head bom-material-master-head' },
      h(
        'div',
        null,
        h('div', { className: 'bom-title' }, t('materialMasterTitle')),
        h('div', { className: 'bom-subtitle' }, t('materialMasterSubtitle'))
      ),
      h(
        'div',
        { className: 'bom-head-actions bom-material-master-head-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button bom-profile-add-button',
            onClick: openAddMaterialDialog,
            disabled: Boolean(props.busy)
          },
          t('addMaterialMaster')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button',
            onClick: () => openMergeDialog(null),
            disabled: Boolean(props.busy)
          },
          t('confirmMaterialMerge')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button bom-profile-submit-button',
            onClick: openIndexDialog,
            disabled: Boolean(props.busy)
          },
          t('indexKnowledgebase')
        )
      )
    ),
    props.indexResult && Array.isArray(props.indexResult.results)
      ? h(
          'section',
          { className: 'bom-card' },
          h('div', { className: 'bom-card-title' }, t('indexKnowledgebase')),
          h(
            'div',
            { className: 'bom-material-master-index-summary' },
            props.indexResult.results.map((item) =>
              h(
                'div',
                { key: item.knowledgebaseId || 'kb-result', className: 'bom-muted' },
                [
                  item.knowledgebaseId,
                  `${item.indexedMaterialCount || 0} ${t('materialMasterList')}`,
                  `${item.createdCount || 0} created`,
                  `${item.skippedCount || 0} skipped`
                ].join(' / ')
              )
            )
          )
        )
      : null,
    h(
      'section',
      { className: 'bom-card' },
      h(
        'div',
        { className: 'bom-card-title bom-card-title-actions' },
        t('materialMasterList'),
        h('span', { className: 'bom-chip' }, t('totalCount', { count: total })),
        h(
          'div',
          { className: 'bom-card-actions bom-material-master-search' },
          h('input', {
            className: 'xui-input',
            value: search,
            placeholder: t('materialMasterSearchPlaceholder'),
            onChange: (event) => setSearch(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && props.onSearch) {
                props.onSearch(search, { standardOnly, page: 1 })
              }
            }
          }),
          h(
            'button',
            {
              className: 'xui-button',
              onClick: () => props.onSearch && props.onSearch(search, { standardOnly, page: 1 }),
              disabled: Boolean(props.busy)
            },
            t('search')
          ),
          h(
            'label',
            { className: 'bom-field-inline bom-material-master-standard-toggle' },
            h('input', {
              type: 'checkbox',
              checked: standardOnly,
              onChange: (event) => {
                const next = Boolean(event.target.checked)
                setStandardOnly(next)
                props.onSearch && props.onSearch(search, { standardOnly: next, page: 1 })
              }
            }),
            h('span', null, t('standardOnly'))
          )
        )
      ),
      h(MaterialMasterTable, {
        items,
        t,
        busy: props.busy,
        onEdit: editMaterial,
        onToggle: props.onToggle,
        onOpenRecommendedMerge: props.onOpenRecommendedMerge,
        onOpenMergeGroup: props.onOpenMergeGroup,
        onFindSimilarMaterials: props.onFindSimilarMaterials
      }),
      h(
        'div',
        { className: 'bom-pagination bom-material-master-pagination' },
        h('span', { className: 'bom-muted' }, t('pageInfo', { page, totalPages, total })),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: () => props.onPage && props.onPage(Math.max(1, page - 1)),
            disabled: Boolean(props.busy) || page <= 1
          },
          t('prevPage')
        ),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: () => props.onPage && props.onPage(Math.min(totalPages, page + 1)),
            disabled: Boolean(props.busy) || page >= totalPages
          },
          t('nextPage')
        )
      )
    ),
    props.mergeGroup
      ? h(MaterialMergeGroupDialog, {
          group: props.mergeGroup,
          busy: props.busy,
          t,
          onClose: props.onCloseMergeGroup,
          onUnmerge: props.onUnmerge
        })
      : null,
    materialDialogOpen
      ? h(MaterialMasterDialog, {
          draft,
          busy: props.busy,
          t,
          onClose: closeMaterialDialog,
          onReset: resetDraft,
          onSubmit: submitDraft,
          onUpdateDraft: updateDraft
      })
      : null,
    mergeDialogOpen
      ? h(MaterialMasterMergeDialog, {
          draft: mergeDraft,
          candidates: mergeCandidates,
          busy: props.busy,
          t,
          onClose: closeMergeDialog,
          onSubmit: submitMerge,
          onChange: setMergeDraft,
          onSearchStandardMaterials: props.onSearchStandardMaterials
        })
      : null,
    indexDialogOpen
      ? h(MaterialMasterKnowledgebaseIndexDialog, {
          busy: props.busy,
          indexResult: props.indexResult,
          knowledgebaseId,
          knowledgebaseOptions,
          t,
          onClose: closeIndexDialog,
          onSubmit: submitReindex,
          onSelectKnowledgebase: setKnowledgebaseId
        })
      : null
  )
}

function MaterialMasterDialog(props) {
  const t = props.t
  const draft = props.draft || EMPTY_DRAFT
  const title = draft.materialId ? t('editMaterialMaster') : t('addMaterialMaster')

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
            onChange: (event) => props.onUpdateDraft && props.onUpdateDraft(key, event.target.value)
          },
          inputProps || {}
        )
      )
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
        'aria-label': title
      },
      h(
        'form',
        {
          className: 'bom-material-master-form',
          onSubmit: props.onSubmit
        },
        h(
          'div',
          { className: 'bom-detail-head bom-profile-dialog-head' },
          h(
            'div',
            null,
            h('div', { className: 'bom-card-title' }, title),
            h('div', { className: 'bom-muted' }, t('materialMasterSubtitle'))
          ),
          h('button', { type: 'button', className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
        ),
        h(
          'div',
          { className: 'bom-profile-dialog-body' },
          h(
            'section',
            { className: 'bom-card bom-profile-dialog-section' },
            h('div', { className: 'bom-card-title' }, t('basicInformation')),
            h(
              'div',
              { className: 'bom-profile-dialog-section-body' },
              h(
                'div',
                { className: 'bom-material-master-grid bom-profile-dialog-grid' },
                fieldInput('materialNo', t('materialNo')),
                fieldInput('materialName', t('materialName')),
                fieldInput('specification', t('specification')),
                fieldInput('category', t('category')),
                fieldInput('unit', t('unit')),
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('status'),
                  h(
                    'select',
                    {
                      className: 'xui-input',
                      value: draft.status || 'active',
                      onChange: (event) => props.onUpdateDraft && props.onUpdateDraft('status', event.target.value)
                    },
                    ['active', 'inactive'].map((status) =>
                      h('option', { key: status, value: status }, t(`materialMasterStatus_${status}`))
                    )
                  )
                )
              )
            )
          ),
          h(
            'section',
            { className: 'bom-card bom-profile-dialog-section' },
            h('div', { className: 'bom-card-title' }, t('description')),
            h(
              'div',
              { className: 'bom-profile-dialog-section-body' },
              h(
                'div',
                { className: 'bom-material-master-wide-grid' },
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('aliases'),
                  h('textarea', {
                    className: 'xui-input bom-material-master-textarea',
                    value: draft.aliasesText || '',
                    onChange: (event) => props.onUpdateDraft && props.onUpdateDraft('aliasesText', event.target.value)
                  })
                ),
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('keywords'),
                  h('textarea', {
                    className: 'xui-input bom-material-master-textarea',
                    value: draft.keywordsText || '',
                    onChange: (event) => props.onUpdateDraft && props.onUpdateDraft('keywordsText', event.target.value)
                  })
                ),
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('description'),
                  h('textarea', {
                    className: 'xui-input bom-material-master-textarea',
                    value: draft.description || '',
                    onChange: (event) => props.onUpdateDraft && props.onUpdateDraft('description', event.target.value)
                  })
                ),
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('sourceNote'),
                  h('textarea', {
                    className: 'xui-input bom-material-master-textarea',
                    value: draft.sourceNote || '',
                    onChange: (event) => props.onUpdateDraft && props.onUpdateDraft('sourceNote', event.target.value)
                  })
                )
              )
            )
          )
        ),
        h(
          'div',
          { className: 'bom-dialog-actions bom-material-master-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button',
              onClick: props.onClose,
              disabled: Boolean(props.busy)
            },
            t('cancel')
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button',
              onClick: props.onReset,
              disabled: Boolean(props.busy)
            },
            t('reset')
          ),
          h(
            'button',
            {
              type: 'submit',
              className: 'xui-button bom-profile-submit-button',
              disabled: Boolean(props.busy)
            },
            props.busy ? t('saving') : t('saveMaterialMaster')
          )
        )
      )
    )
  )
}

function MaterialMasterKnowledgebaseIndexDialog(props) {
  const t = props.t
  const knowledgebaseOptions = props.knowledgebaseOptions || []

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
        'aria-label': t('indexKnowledgebase')
      },
      h(
        'div',
        { className: 'bom-detail-head bom-profile-dialog-head' },
        h(
          'div',
          null,
          h('div', { className: 'bom-card-title' }, t('indexKnowledgebase')),
          h('div', { className: 'bom-muted' }, t('materialMasterSubtitle'))
        ),
        h('button', { type: 'button', className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-profile-dialog-body' },
        h(
          'section',
          { className: 'bom-card bom-profile-dialog-section' },
          h('div', { className: 'bom-card-title' }, t('knowledgebaseId')),
          h(
            'div',
            { className: 'bom-profile-dialog-section-body' },
            h(
              'div',
              { className: 'bom-score-grid bom-profile-dialog-grid' },
              h(
                'label',
                { className: 'bom-field-control' },
                t('knowledgebaseId'),
                h(
                  'select',
                  {
                    className: 'xui-input',
                    value: props.knowledgebaseId,
                    onChange: (event) => props.onSelectKnowledgebase && props.onSelectKnowledgebase(event.target.value)
                  },
                  h('option', { value: '' }, knowledgebaseOptions.length ? t('selectKnowledgebase') : t('noKnowledgebases')),
                  knowledgebaseOptions.map((option) =>
                    h('option', { key: option.id, value: option.id }, option.name || option.id)
                  )
                )
              )
            )
          )
        ),
        props.indexResult && Array.isArray(props.indexResult.results)
          ? h(
              'section',
              { className: 'bom-card bom-profile-dialog-section' },
              h('div', { className: 'bom-card-title' }, t('indexDone')),
              h(
                'div',
                { className: 'bom-profile-dialog-section-body' },
                h(
                  'div',
                  { className: 'bom-material-master-index-summary' },
                  props.indexResult.results.map((item) =>
                    h(
                      'div',
                      { key: item.knowledgebaseId || 'kb-result', className: 'bom-muted' },
                      [
                        item.knowledgebaseId,
                        `${item.indexedMaterialCount || 0} ${t('materialMasterList')}`,
                        `${item.createdCount || 0} created`,
                        `${item.skippedCount || 0} skipped`
                      ].join(' / ')
                    )
                  )
                )
              )
            )
          : null
      ),
      h(
        'div',
        { className: 'bom-dialog-actions bom-material-master-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button',
            onClick: props.onClose,
            disabled: Boolean(props.busy)
          },
          t('cancel')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button bom-profile-submit-button',
            onClick: props.onSubmit,
            disabled: Boolean(props.busy)
          },
          props.busy === 'reindex_material_masters_to_knowledgebase' ? t('indexing') : t('indexKnowledgebase')
        )
      )
    )
  )
}

function MaterialMergeGroupDialog(props) {
  const t = props.t
  const group = props.group || {}
  const standard = group.standardMaterial || {}
  const mappings = group.mappings || []
  const events = group.events || []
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
        'aria-label': t('materialMergeGroup')
      },
      h(
        'div',
        { className: 'bom-detail-head bom-profile-dialog-head' },
        h(
          'div',
          null,
          h('div', { className: 'bom-card-title' }, t('materialMergeGroup')),
          h('div', { className: 'bom-muted' }, [standard.materialNo, standard.materialName].filter(Boolean).join(' / ') || '-')
        ),
        h('button', { type: 'button', className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-profile-dialog-body' },
        h(
          'section',
          { className: 'bom-card bom-profile-dialog-section' },
          h('div', { className: 'bom-card-title' }, t('mergeMappings')),
          h(
            'div',
            { className: 'xui-table-wrap bom-table-wrap' },
            h(
              'table',
              { className: 'xui-table bom-table' },
              h('thead', null, h('tr', null, h('th', null, t('materialNo')), h('th', null, t('materialName')), h('th', null, t('relationType')), h('th', null, t('operation')))),
              h(
                'tbody',
                null,
                mappings.length
                  ? mappings.map((mapping) =>
                      h(
                        'tr',
                        { key: mapping.id || mapping.materialMasterId },
                        h('td', { className: 'bom-code' }, valueOrDash(mapping.materialNo)),
                        h('td', null, valueOrDash(mapping.materialName)),
                        h('td', null, t(`mergeRelation_${mapping.relationType || 'merged'}`)),
                        h(
                          'td',
                          null,
                          mapping.relationType === 'self'
                            ? h('span', { className: 'bom-muted' }, '-')
                            : h(
                                'button',
                                {
                                  className: 'xui-button',
                                  onClick: () => props.onUnmerge && props.onUnmerge(mapping),
                                  disabled: Boolean(props.busy)
                                },
                                t('unmergeMaterial')
                              )
                        )
                      )
                    )
                  : h('tr', null, h('td', { colSpan: 4, className: 'bom-empty-inline' }, t('noMergeMappings')))
              )
            )
          )
        ),
        h(
          'section',
          { className: 'bom-card bom-profile-dialog-section' },
          h('div', { className: 'bom-card-title' }, t('auditEvents')),
          h(
            'div',
            { className: 'bom-evidence-list' },
            events.length
              ? events.slice(0, 20).map((event) =>
                  h(
                    'div',
                    { className: 'bom-evidence-item', key: event.id || event.createdAt },
                    h('div', { className: 'bom-evidence-head' }, h('span', { className: 'bom-code' }, valueOrDash(event.eventType)), h('span', { className: 'bom-muted' }, formatDateTime(event.createdAt))),
                    h('div', { className: 'bom-muted' }, valueOrDash(event.createdById))
                  )
                )
              : h('div', { className: 'bom-empty-inline' }, t('noAuditEvents'))
          )
        )
      )
    )
  )
}

function MaterialMasterTable(props) {
  const t = props.t
  const items = props.items || []
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap bom-material-master-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-material-master-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('materialNo')),
          h('th', null, t('materialName')),
          h('th', null, t('specification')),
          h('th', null, t('category')),
          h('th', null, t('unit')),
          h('th', null, t('status')),
          h('th', null, t('standardMaterialOwnership')),
          h('th', null, t('aliases')),
          h('th', null, t('updatedAt')),
          h('th', null, t('operation'))
        )
      ),
      h(
        'tbody',
        null,
        items.length
          ? items.map((item) =>
              {
                const itemKey = item.id || item.materialNo || ''
                const aiBusy = props.busy === `prepare_material_master_similarity_ai_chat_message:${itemKey}`
                const hasRecommendedMerge = hasMaterialSimilarityRecommendations(item)
                const recommendationBusy = props.busy === `get_material_master_similarity_review:${itemKey}`
                return h(
                  'tr',
                  { key: item.id || item.materialNo },
                  h('td', { className: 'bom-code' }, valueOrDash(item.materialNo)),
                  h('td', null, valueOrDash(item.materialName)),
                  h('td', null, valueOrDash(item.specification)),
                  h('td', null, valueOrDash(item.category)),
                  h('td', null, valueOrDash(item.unit)),
                  h(
                    'td',
                    null,
                    h(
                      'span',
                      { className: item.status === 'inactive' ? 'bom-chip bom-chip-muted' : 'bom-chip' },
                      t(`materialMasterStatus_${item.status || 'active'}`)
                    )
                  ),
                  h(
                    'td',
                    null,
                    h(MaterialStandardOwnershipCell, { item, t })
                  ),
                  h('td', null, compactList(item.aliases)),
                  h('td', null, formatDateTime(item.updatedAt)),
                  h(
                    'td',
                    null,
                    h(
                      'div',
                      { className: 'bom-row-actions bom-material-master-row-actions' },
                      h(
                        'button',
                        { type: 'button', className: 'xui-button', onClick: () => props.onEdit && props.onEdit(item), disabled: Boolean(props.busy) },
                        t('edit')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'xui-button',
                          onClick: () => props.onToggle && props.onToggle(item),
                          disabled: Boolean(props.busy)
                        },
                        item.status === 'inactive' ? t('enable') : t('disable')
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'xui-button bom-material-master-ai-button',
                          onClick: () => props.onFindSimilarMaterials && props.onFindSimilarMaterials(item),
                          disabled: Boolean(props.busy)
                        },
                        aiBusy ? t('aiFindingSimilarMaterials') : t('aiFindSimilarMaterials')
                      ),
                      hasRecommendedMerge
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'xui-button bom-material-master-recommendation-button',
                              onClick: () => props.onOpenRecommendedMerge && props.onOpenRecommendedMerge(item),
                              disabled: Boolean(props.busy)
                            },
                            recommendationBusy ? t('loadingData') : t('confirmRecommendedMerge')
                          )
                        : null,
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'xui-button',
                          onClick: () => props.onOpenMergeGroup && props.onOpenMergeGroup(item),
                          disabled: Boolean(props.busy)
                        },
                        t('mergeGroup')
                      )
                    )
                  )
                )
              }
            )
          : h('tr', null, h('td', { colSpan: 10, className: 'bom-empty-inline' }, t('materialMasterNoData')))
      )
    )
  )
}

function MaterialStandardOwnershipCell(props) {
  const item = props.item || {}
  const t = props.t
  if (item.isStandard) {
    return h('span', { className: 'bom-chip' }, t('standardMaterial'))
  }
  if (item.standardMaterialMasterId || item.standardMaterialNo) {
    return h(
      'div',
      { className: 'bom-material-standard-cell' },
      h('span', { className: 'bom-chip bom-chip-muted' }, t('belongsToStandardMaterial')),
      h('span', { className: 'bom-code' }, valueOrDash(item.standardMaterialNo || item.standardMaterialMasterId)),
      item.standardMaterialName ? h('span', { className: 'bom-muted' }, item.standardMaterialName) : null
    )
  }
  return h('span', { className: 'bom-chip bom-chip-muted' }, t('nonStandardMaterial'))
}

function hasMaterialSimilarityRecommendations(item) {
  const review = item && item.aiSimilarityReview
  return Boolean(
    review &&
      review.status === 'completed' &&
      Array.isArray(review.recommendedCandidates) &&
      review.recommendedCandidates.length
  )
}

function materialMasterToMergeCandidate(item, rank) {
  const score = typeof item.score === 'number' ? item.score : typeof item.matchScore === 'number' ? item.matchScore : 1
  const confidence = typeof item.confidence === 'number' ? item.confidence : score
  return {
    candidateKey: item.id || item.materialNo || `material-${rank}`,
    rank,
    materialMasterId: item.id || '',
    materialNo: item.materialNo || '',
    materialName: item.materialName || '',
    category: item.category || '',
    specification: item.specification || '',
    unit: item.unit || '',
    standardMaterialMasterId: item.standardMaterialMasterId || '',
    standardMaterialNo: item.standardMaterialNo || '',
    standardMaterialName: item.standardMaterialName || '',
    sourceMaterialMasterId: item.sourceMaterialMasterId || '',
    sourceMaterialNo: item.sourceMaterialNo || '',
    sourceMaterialName: item.sourceMaterialName || '',
    mergeRelationType: item.mergeRelationType || '',
    standardResolutionMethod: item.standardResolutionMethod || '',
    score,
    confidence,
    reason: item.reason || item.matchReason || '',
    recommendationType: item.recommendationType || ''
  }
}

function sameMaterialIdentity(left, right) {
  return Boolean(left && right && left.id && right.id && left.id === right.id) ||
    Boolean(left && right && left.materialNo && right.materialNo && left.materialNo === right.materialNo)
}

function compactList(values) {
  const list = Array.isArray(values) ? values.filter(Boolean).slice(0, 3) : []
  if (!list.length) {
    return h('span', { className: 'bom-muted' }, '-')
  }
  return h(
    'div',
    { className: 'bom-chip-list' },
    list.map((value, index) =>
      h('span', { className: 'bom-chip bom-chip-muted', key: `${String(value)}:${index}` }, String(value))
    )
  )
}

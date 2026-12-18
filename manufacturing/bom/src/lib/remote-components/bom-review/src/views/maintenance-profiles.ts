import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
const { field, statCard, operationTag, reviewStatus, matchReviewStatus, contractStatus, technicalDifferenceChipClass, decisionTag, formatRetrievalProvider, formatRetrievalMode, formatTraceRetrievalMode, formatProviderRetrievalMode, formatTraceValue, formatTraceProviderFilters, traceMergeMatchesCandidate, differenceStatusClass, differenceStatusTag, bomDifferenceLocation, materialRowDifferenceClass, productTitle, productSubTitle, recommendedBom, differenceSummary, joinLimited, agentReviewStatusLabel, agentReviewStatusTag, aiProfileStatusLabel, aiProfileStatusTag, productProfileStatusLabel, productProfileStatusTag, agentReviewDecisionLabel, agentReviewCandidateLabel, summarizeInline, agentReviewCompact, candidateList, confidenceBar, scoreFormulaCell, formulaPanel, formulaTermDetails, formatFormulaNumber, highlightText, formatConfidence, resolveText, buildDrafts, flattenMaterialTree, cleanMaterialDetail, attachTechnicalDataToProductRows, groupTechnicalRowsByLine, normalizeLineNo, collectProductTechnicalAttributes, collectProductTechnicalDifferences, valueOrDash, clippedText, expandableText, formatProtocolFeatures, formatSourceDocumentLabel, hasSourceDocumentFileRef, sourceDocumentBusyKey, normalizeSourceDocumentPayload, compactObject, formatDateTime, escapeRegExp } = fmt

const PRODUCT_PROFILE_TEXT_SECTIONS = [
  { key: 'basicProfileText', labelKey: 'basicTechnicalAttributesProfile' },
  { key: 'relationProfileText', labelKey: 'bomComponentHierarchyProfile' },
  { key: 'tableProfileText', labelKey: 'bomComponentHierarchyTableProfile' }
]

function getProfileTextSections(profile, t) {
  const source = profile || {}
  return PRODUCT_PROFILE_TEXT_SECTIONS.map((section) => {
    return {
      key: section.key,
      label: t(section.labelKey),
      value: source[section.key] || ''
    }
  })
}

function getProfileSummaryText(profile) {
  const source = profile || {}
  return (
    source.basicProfileText ||
    source.relationProfileText ||
    source.tableProfileText ||
    source.summary ||
    source.modelRationale ||
    ''
  )
}

export function MaintenanceView(props) {
  const t = props.t
  const data = props.data || {}
  const meta = data.meta || {}
  const recentImports = meta.recentImports || []
  const preview = props.preview
  const previewErrors = (preview && preview.errors) || []
  const previewWarnings = (preview && preview.warnings) || []
  const treeRows = flattenMaterialTree(preview ? preview.treePreview || [] : data.items || [])
  const root = preview && preview.root

  return h(
    'div',
    { className: 'bom-stack bom-maintenance' },
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('uploadExcel')),
      h(
        'div',
        { className: 'bom-upload-panel' },
        h(
          'label',
          { className: 'xui-button bom-file-button bom-maintenance-file-button' },
          t('chooseFile'),
          h('input', {
            type: 'file',
            accept: '.xlsx,.xls',
            onChange: (event) => props.onFileChange((event.target.files && event.target.files[0]) || null)
          })
        ),
        h(
          'div',
          { className: 'bom-file-name' },
          props.selectedFile ? `${t('selectedFile')}：${props.selectedFile.name}` : t('noFile')
        ),
        h(
          'button',
          {
            className: 'xui-button bom-maintenance-action-button',
            onClick: props.onPreview,
            disabled: !props.selectedFile || Boolean(props.busy)
          },
          props.busy === 'preview' ? t('previewing') : t('previewImport')
        ),
        h(
          'button',
          {
            className: 'xui-button bom-maintenance-action-button',
            onClick: props.onCommit,
            disabled: !props.selectedFile || !preview || preview.canCommit === false || Boolean(props.busy)
          },
          props.busy === 'commit' ? t('importing') : t('confirmImport')
        )
      )
    ),
    preview &&
      h(
        'section',
        { className: 'bom-card' },
        h('div', { className: 'bom-card-title' }, t('previewSummary')),
        h(
          'div',
          { className: 'bom-fields bom-maintenance-fields' },
          field(t('worksheet'), preview.worksheetName || '-'),
          field(t('rowCount'), preview.rowCount || 0),
          field(t('rootMaterial'), root ? `${root.itemNumber || '-'} ${root.name || ''}` : '-'),
          field(t('version'), root && root.version ? root.version : '-')
        ),
        preview.duplicate && preview.duplicate.exists
          ? h(
              'div',
              { className: 'bom-warning bom-maintenance-warning' },
              `${t('duplicateDetected')} ${preview.duplicate.replacedItemCount || 0} rows`
            )
          : null,
        previewErrors.length
          ? h('div', { className: 'bom-error-list' }, h('strong', null, t('errors')), previewErrors.map((item, index) => h('div', { key: `${item}:${index}` }, item)))
          : null,
        previewWarnings.length
          ? h('div', { className: 'bom-warning-list' }, h('strong', null, t('warnings')), previewWarnings.map((item, index) => h('div', { key: `${item}:${index}` }, item)))
          : null
      ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('recentImports')),
      recentImports.length
        ? h(
            'div',
            { className: 'bom-import-list' },
            recentImports.map((item) => {
              const deleteBusyKey = `delete:${item.id}`
              const understandBusyKey = `prepare_imported_bom_profile_ai_understanding_chat_message:${item.id}`
              const confirmKey = `delete_import:${item.id}`
              const isConfirmingDelete = props.confirmingAction === confirmKey
              return h(
                'div',
                { className: 'bom-import-row', key: item.id },
                h(
                  'button',
                  {
                    className: item.id === meta.selectedRootId ? 'bom-import-item active' : 'bom-import-item',
                    onClick: () => props.onSelectRoot(item.id),
                    disabled: Boolean(props.busy)
                  },
                  h('span', { className: 'bom-code', title: item.itemNumber || '-' }, item.itemNumber || '-'),
                  h('span', { title: item.name || item.chineseDescription || '-' }, item.name || item.chineseDescription || '-'),
                  h('span', { className: 'bom-muted', title: item.version || '-' }, item.version || '-'),
                  h('span', { className: 'bom-muted', title: formatDateTime(item.importedAt) }, formatDateTime(item.importedAt))
                ),
                h(
                  'div',
                  { className: 'bom-import-actions' },
                  aiProfileStatusTag(item.aiProfile, t),
                  h(
                    'button',
                    {
                      className: 'xui-button bom-understand-import',
                      onClick: () => props.onUnderstandRoot(item),
                      disabled: Boolean(props.busy)
                    },
                    props.busy === understandBusyKey ? t('understandingBomProfile') : t('understandBomProfile')
                  ),
                  h(
                    'button',
                    {
                      className: 'xui-button bom-delete-import',
                      onClick: () => props.onDeleteRoot(item),
                      disabled: Boolean(props.busy)
                    },
                    props.busy === deleteBusyKey ? t('deleting') : isConfirmingDelete ? t('confirmDeleteImportAction') : t('delete')
                  )
                )
              )
            })
          )
        : h('div', { className: 'bom-empty-inline' }, t('noRecentImports'))
    ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, preview ? t('treePreview') : t('persistedTree')),
      h(MaterialTreeTable, { rows: treeRows, t })
    )
  )
}

export function ProductProfileView(props) {
  const t = props.t
  const data = props.data || {}
  const meta = data.meta || {}
  const recentImports = meta.recentImports || []
  const manualProductProfiles = meta.manualProductProfiles || []
  const profileRows = [
    ...manualProductProfiles.map((profile) => ({
      id: profile.profileId || profile.profileKey,
      itemNumber: profile.itemNumber || profile.productCode || profile.profileKey,
      name: profile.title || profile.profileKey || profile.productCode,
      version: profile.version,
      importedAt: profile.updatedAt,
      isManualProfile: true,
      productProfile: {
        ...profile,
        id: profile.profileId,
        profileSource: profile.profileSource || 'manual'
      }
    })),
    ...recentImports
  ]

  function renderChipList(values, limit) {
    const list = Array.isArray(values) ? values.filter(Boolean).slice(0, limit || 4) : []
    if (!list.length) {
      return h('span', { className: 'bom-muted' }, '-')
    }
    return h(
      'div',
      { className: 'bom-chip-list bom-profile-chip-list' },
      list.map((value, index) =>
        h('span', { className: 'bom-chip', key: `${String(value)}:${index}`, title: String(value) }, String(value))
      )
    )
  }

  function renderAttributeList(attributes) {
    const list = Array.isArray(attributes) ? attributes.filter((item) => item && item.value).slice(0, 5) : []
    if (!list.length) {
      return h('span', { className: 'bom-muted' }, '-')
    }
    return h(
      'div',
      { className: 'bom-profile-attribute-list' },
      list.map((item, index) =>
        h(
          'span',
          { className: 'bom-profile-attribute', key: `${item.key || item.label || 'attr'}:${index}` },
          h('span', { className: 'bom-muted' }, item.label || item.key || '-'),
          h('strong', null, valueOrDash(item.value))
        )
      )
    )
  }

  return h(
    'div',
    { className: 'bom-stack bom-product-profile' },
      h(
        'section',
        { className: 'bom-card' },
      h(
        'div',
        { className: 'bom-card-title bom-card-title-actions' },
        t('productProfileList'),
        h('span', { className: 'bom-chip' }, t('totalCount', { count: profileRows.length })),
        h('span', { className: 'bom-muted bom-profile-preview-hint' }, t('productProfilePreviewHint')),
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button bom-profile-add-button',
            onClick: props.onAddManualProfile,
            disabled: Boolean(props.busy)
          },
          t('addProductProfile')
        )
      ),
      profileRows.length
        ? h(
            'div',
            { className: 'xui-table-wrap bom-table-wrap bom-profile-table-wrap' },
            h(
              'table',
              { className: 'xui-table bom-table bom-profile-table' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, t('productProfileRoot')),
                  h('th', null, t('version')),
                  h('th', null, t('productProfileStatus')),
                  h('th', null, t('confidence')),
                  h('th', null, t('productProfileSummary')),
                  h('th', null, t('productProfileAttributes')),
                  h('th', null, t('productProfileProtocolFeatures')),
                  h('th', null, t('productProfileComponents')),
                  h('th', null, t('productProfileUpdatedAt')),
                  h('th', null, t('operation'))
                )
              ),
              h(
                'tbody',
                null,
                profileRows.map((item) => {
                  const profile = item.productProfile || {}
                  const componentFacts = Array.isArray(profile.componentFacts) ? profile.componentFacts : []
                  const features = Array.isArray(profile.protocolFeatures) ? profile.protocolFeatures : []
                  const isManualProfile = Boolean(item.isManualProfile)
                  const manualProfileId = profile.id || profile.profileId
                  const deleteManualBusyKey = `delete_manual_product_profile:${manualProfileId}`
                  const isConfirmingManualDelete = props.confirmingAction === deleteManualBusyKey
                  const summaryText = getProfileSummaryText(profile)
                  return h(
                    'tr',
                    {
                      key: item.id || item.itemNumber,
                      className: 'bom-profile-row-clickable',
                      role: 'button',
                      tabIndex: 0,
                      onClick: () => props.onPreviewProfile && props.onPreviewProfile(item),
                      onKeyDown: (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          props.onPreviewProfile && props.onPreviewProfile(item)
                        }
                      }
                    },
                    h(
                      'td',
                      null,
                      h('div', { className: 'bom-code', title: item.itemNumber || '-' }, item.itemNumber || '-'),
                      h(
                        'div',
                        { className: 'bom-muted bom-profile-root-name', title: item.name || item.chineseDescription || '-' },
                        item.name || item.chineseDescription || '-'
                      ),
                      isManualProfile
                        ? h('span', { className: 'bom-chip bom-chip-muted' }, t('manualProductProfile'))
                        : h('span', { className: 'bom-chip bom-chip-muted' }, t('standardPbomDerived'))
                    ),
                    h('td', null, valueOrDash(item.version)),
                    h('td', null, productProfileStatusTag(profile, t)),
                    h('td', null, formatConfidence(profile.confidence)),
                    h(
                      'td',
                      null,
                      h('div', { className: 'bom-profile-summary', title: summaryText }, summaryText || '-')
                    ),
                    h('td', null, renderAttributeList(profile.basicAttributes)),
                    h('td', null, renderChipList(features, 4)),
                    h('td', null, h('span', { className: componentFacts.length ? 'bom-chip' : 'bom-chip bom-chip-muted' }, String(componentFacts.length))),
                    h('td', null, formatDateTime(profile.updatedAt || profile.profiledAt || item.importedAt)),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'bom-profile-actions' },
                        isManualProfile
                          ? h(
                              'button',
                              {
                                className: 'xui-button bom-edit',
                                onClick: (event) => {
                                  event.stopPropagation()
                                  props.onEditManualProfile && props.onEditManualProfile(item)
                                },
                                disabled: Boolean(props.busy) || !manualProfileId
                              },
                              t('edit')
                            )
                          : null,
                        isManualProfile
                          ? h(
                              'button',
                              {
                                className: 'xui-button bom-delete-profile',
                                onClick: (event) => {
                                  event.stopPropagation()
                                  props.onDeleteManualProfile && props.onDeleteManualProfile(item)
                                },
                                disabled: Boolean(props.busy) || !manualProfileId
                              },
                              props.busy === deleteManualBusyKey
                                ? t('deleting')
                                : isConfirmingManualDelete
                                  ? t('confirmDeleteProductProfileAction')
                                  : t('delete')
                            )
                          : null,
                        null
                      )
                    )
                  )
                })
              )
            )
          )
        : h('div', { className: 'bom-empty-inline' }, t('productProfileNoData'))
    )
  )
}

export function ProductProfileManualDialog(props) {
  const t = props.t
  const dialog = props.dialog || {}
  const title = dialog.profileId ? t('editProductProfile') : t('addProductProfile')

  function updateField(key, value) {
    props.onChange && props.onChange({ [key]: value })
  }

  function textInput(key, label, inputProps?) {
    return h(
      'label',
      { className: 'bom-field-control' },
      label,
      h(
        'input',
        Object.assign(
          {
            className: 'xui-input',
            value: dialog[key] || '',
            onChange: (event) => updateField(key, event.target.value)
          },
          inputProps || {}
        )
      )
    )
  }

  function profileTextArea(key, label) {
    return h(
      'section',
      { className: 'bom-card bom-profile-dialog-section', key },
      h('div', { className: 'bom-card-title' }, label),
      h(
        'div',
        { className: 'bom-profile-dialog-section-body bom-profile-text-field-body' },
        h('textarea', {
          className: 'xui-input bom-profile-manual-textarea',
          value: dialog[key] || '',
          'aria-label': label,
          onChange: (event) => updateField(key, event.target.value)
        })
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
        className: 'bom-profile-dialog bom-profile-manual-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title
      },
      h(
        'form',
        {
          className: 'bom-profile-manual-form',
          onSubmit: (event) => {
            event.preventDefault()
            props.onSubmit && props.onSubmit(dialog)
          }
        },
        h(
          'div',
          { className: 'bom-detail-head bom-profile-dialog-head' },
          h(
            'div',
            null,
            h('div', { className: 'bom-card-title' }, title),
            h('div', { className: 'bom-muted' }, t('manualProductProfile'))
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
                { className: 'bom-profile-manual-grid' },
                textInput('title', t('title'), { required: true }),
                textInput('profileKey', 'profileKey'),
                textInput('itemNumber', t('itemNumber')),
                textInput('productCode', t('productCode')),
                textInput('version', t('version')),
                h(
                  'label',
                  { className: 'bom-field-control' },
                  t('status'),
                  h(
                    'select',
                    {
                      className: 'xui-input',
                      value: dialog.status || 'active',
                      onChange: (event) => updateField('status', event.target.value)
                    },
                    ['active', 'confirmed', 'pending', 'archived'].map((status) =>
                      h('option', { key: status, value: status }, productProfileStatusLabel({ id: status, status }, t))
                    )
                  )
                ),
                textInput('summary', t('productProfileSummary')),
                textInput('sourceNote', t('sourceNote'))
              )
            )
          ),
          PRODUCT_PROFILE_TEXT_SECTIONS.map((section) => profileTextArea(section.key, t(section.labelKey)))
        ),
        h(
          'div',
          { className: 'bom-dialog-actions bom-profile-manual-actions' },
          h('button', { type: 'button', className: 'xui-button', onClick: props.onClose, disabled: props.busy }, t('cancel')),
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button bom-profile-submit-button',
              disabled: props.busy,
              onClick: () => props.onSubmit && props.onSubmit(dialog)
            },
            props.busy ? t('savingProductProfile') : t('saveProductProfile')
          )
        )
      )
    )
  )
}

export function ProductProfilePreviewDialog(props) {
  const t = props.t
  const row = props.row || {}
  const profile = row.productProfile || {}
  const title =
    row.name ||
    profile.title ||
    row.itemNumber ||
    profile.itemNumber ||
    profile.productCode ||
    profile.profileKey ||
    t('productProfilePreview')
  const profileTextSections = getProfileTextSections(profile, t)
  const structuredProfile = compactObject({
    fields: profile.fields,
    basicAttributes: profile.basicAttributes,
    protocolFeatures: profile.protocolFeatures,
    componentRows: profile.componentRows,
    componentFacts: profile.componentFacts,
    componentHierarchy: profile.componentHierarchy,
    evidence: profile.evidence,
    confidence: profile.confidence
  })
  const hasStructuredValue = Object.keys(structuredProfile).length > 0

  return h(
    'div',
    { className: 'bom-detail-overlay bom-profile-preview-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'section',
      {
        className: 'bom-profile-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('productProfilePreview')
      },
      h(
        'div',
        { className: 'bom-detail-head bom-profile-dialog-head' },
        h(
          'div',
          null,
          h('div', { className: 'bom-card-title' }, t('productProfilePreview')),
          h('div', { className: 'bom-muted' }, [title, profile.profileSource, profile.status].filter(Boolean).join(' / ') || '-')
        ),
        h('button', { className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-profile-dialog-body' },
        h(
          'section',
          { className: 'bom-card bom-profile-dialog-section' },
          h('div', { className: 'bom-card-title' }, t('overview')),
          h(
            'div',
            { className: 'bom-profile-dialog-section-body' },
            h(
              'div',
              { className: 'bom-score-grid bom-profile-dialog-grid' },
              field(t('productProfileKey'), valueOrDash(profile.profileKey)),
              field(t('productProfileSource'), valueOrDash(profile.profileSource)),
              field(t('productProfileStatus'), productProfileStatusTag(profile, t)),
              field(t('itemNumber'), valueOrDash(profile.itemNumber || row.itemNumber)),
              field(t('productCode'), valueOrDash(profile.productCode)),
              field(t('version'), valueOrDash(profile.version || row.version)),
              field(t('productProfileRootId'), valueOrDash(profile.rootId || (row.isManualProfile ? undefined : row.id))),
              field(t('productProfileUpdatedAt'), formatDateTime(profile.updatedAt || profile.profiledAt || row.importedAt))
            )
          )
        ),
        profileTextSections.map((section) =>
          h(
            'section',
            { className: 'bom-card bom-profile-dialog-section', key: section.key },
            h('div', { className: 'bom-card-title' }, section.label),
            h(
              'div',
              { className: 'bom-profile-dialog-section-body bom-profile-text-field-body' },
              section.value
                ? h('pre', { className: 'bom-profile-preview-pre bom-profile-text-pre' }, section.value)
                : h('div', { className: 'bom-empty-inline' }, t('productProfilePreviewNoData'))
            )
          )
        ),
        h(
          'section',
          { className: 'bom-card bom-profile-dialog-section' },
          h('div', { className: 'bom-card-title' }, t('productProfileStructuredValue')),
          h(
            'div',
            { className: 'bom-profile-dialog-section-body bom-profile-structured-body' },
            hasStructuredValue
              ? h('pre', { className: 'bom-profile-preview-pre' }, JSON.stringify(structuredProfile, null, 2))
              : h('div', { className: 'bom-empty-inline' }, t('productProfilePreviewNoData'))
          )
        )
      )
    )
  )
}

export function MaterialTreeTable(props) {
  const t = props.t
  const rows = props.rows || []
  const showDifferenceColumn =
    props.showDifferenceColumn || rows.some((entry) => ((entry.row && entry.row.differenceMarkers) || []).length)

  function clippedCell(value, className) {
    const text = valueOrDash(value)
    return h('td', { className }, h('span', { className: 'bom-cell-clip', title: String(text) }, text))
  }

  function renderDifferenceCell(markers) {
    if (!markers || !markers.length) return h('span', { className: 'bom-muted' }, '-')
    return h(
      'div',
      { className: 'bom-tree-diff-cell' },
      markers.map((marker, markerIndex) =>
        h(
          'div',
          { key: `${marker.featureKey}:${marker.status}:${markerIndex}`, className: 'bom-tree-diff-cell-line' },
          differenceStatusTag(marker.status),
          h(
            'span',
            { className: 'bom-tree-diff-label' },
            [marker.component, marker.featureKey, marker.targetValue || marker.quantity].filter(Boolean).join(' / ') ||
              valueOrDash(marker.bomItemName)
          )
        )
      )
    )
  }

  return h(
    'div',
    {
      className: ['xui-table-wrap bom-table-wrap bom-material-table-wrap', props.wrapClassName]
        .filter(Boolean)
        .join(' ')
    },
    h(
      'table',
      { className: 'xui-table bom-table bom-material-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { className: 'bom-row-number-cell' }, t('rowNumber')),
          showDifferenceColumn ? h('th', { className: 'bom-col-tree-difference' }, t('differenceStatus')) : null,
          h('th', { className: 'bom-col-level' }, t('structureLevel')),
          h('th', { className: 'bom-col-item-number' }, t('itemNumber')),
          h('th', { className: 'bom-col-name' }, t('name')),
          h('th', { className: 'bom-col-description' }, t('chineseDescription')),
          h('th', { className: 'bom-col-quantity' }, t('quantity')),
          h('th', { className: 'bom-col-unit' }, t('unit')),
          h('th', { className: 'bom-col-version' }, t('version')),
          h('th', { className: 'bom-col-reference' }, t('referenceDesignator')),
          h('th', { className: 'bom-col-material-type' }, t('materialType')),
          h('th', { className: 'bom-col-status' }, t('status')),
          h('th', { className: 'bom-col-detail' }, t('detail'))
        )
      ),
      h(
        'tbody',
        null,
          rows.length
            ? rows.map((entry, index) => {
                const row = entry.row || {}
                const markers = row.differenceMarkers || []
                return h(
                  'tr',
                  {
                    key: row.id || `${row.itemNumber || 'row'}:${index}`,
                    className: materialRowDifferenceClass(markers)
                  },
                h('td', { className: 'bom-row-number-cell' }, index + 1),
                showDifferenceColumn ? h('td', { className: 'bom-col-tree-difference' }, renderDifferenceCell(markers)) : null,
                clippedCell(row.structureLevel, 'bom-col-level'),
                h(
                  'td',
                  { className: 'bom-code bom-col-item-number', style: { paddingLeft: `${12 + entry.depth * 18}px` } },
                  h('span', { className: 'bom-cell-clip', title: String(valueOrDash(row.itemNumber)) }, valueOrDash(row.itemNumber))
                ),
                clippedCell(row.name, 'bom-col-name'),
                clippedCell(row.chineseDescription, 'bom-col-description'),
                clippedCell(row.quantity, 'bom-col-quantity'),
                clippedCell(row.unit, 'bom-col-unit'),
                clippedCell(row.version, 'bom-col-version'),
                clippedCell(row.referenceDesignator, 'bom-col-reference'),
                clippedCell(row.materialType, 'bom-col-material-type'),
                clippedCell(row.status, 'bom-col-status'),
                  h(
                    'td',
                    { className: 'bom-col-detail' },
                    markers.length
                      ? h(
                          'div',
                          { className: 'bom-tree-diff-markers' },
                          markers.map((marker, markerIndex) =>
                            h(
                              'div',
                              { key: `${marker.featureKey}:${marker.status}:${markerIndex}`, className: 'bom-tree-diff-marker' },
                              differenceStatusTag(marker.status),
                              h(
                                'span',
                                { className: 'bom-muted' },
                                [marker.component, marker.featureKey, marker.targetValue || marker.quantity]
                                  .filter(Boolean)
                                  .join(' / ')
                              )
                            )
                          )
                        )
                      : null,
                    h(
                      'details',
                    { className: 'bom-row-detail' },
                    h('summary', null, t('detail')),
                    h('pre', null, JSON.stringify(cleanMaterialDetail(row), null, 2))
                  )
                )
              )
            })
          : h('tr', null, h('td', { colSpan: showDifferenceColumn ? 13 : 12, className: 'bom-empty-inline' }, '-'))
      )
    )
  )
}

import { React, h } from '../vendor'
import * as fmt from '../common/formatters'
const { field, statCard, operationTag, reviewStatus, matchReviewStatus, contractStatus, technicalDifferenceChipClass, decisionTag, formatRetrievalProvider, formatRetrievalMode, formatTraceRetrievalMode, formatProviderRetrievalMode, formatTraceValue, formatTraceProviderFilters, traceMergeMatchesCandidate, differenceStatusClass, differenceStatusTag, bomDifferenceLocation, materialRowDifferenceClass, productTitle, productSubTitle, recommendedBom, differenceSummary, joinLimited, agentReviewStatusLabel, agentReviewStatusTag, aiProfileStatusLabel, aiProfileStatusTag, productProfileStatusLabel, productProfileStatusTag, agentReviewDecisionLabel, agentReviewCandidateLabel, summarizeInline, agentReviewCompact, candidateList, confidenceBar, scoreFormulaCell, formulaPanel, formulaTermDetails, formatFormulaNumber, highlightText, formatConfidence, resolveText, buildDrafts, flattenMaterialTree, cleanMaterialDetail, attachTechnicalDataToProductRows, groupTechnicalRowsByLine, normalizeLineNo, collectProductTechnicalAttributes, collectProductTechnicalDifferences, valueOrDash, clippedText, expandableText, formatProtocolFeatures, formatSourceDocumentLabel, hasSourceDocumentFileRef, sourceDocumentBusyKey, normalizeSourceDocumentPayload, compactObject, formatDateTime, escapeRegExp } = fmt

export function EmptyState(props) {
  const recentWorkOrders = props.recentWorkOrders || []
  const t = props.t
  return h(
    'div',
    { className: 'bom-card bom-empty' },
    h('div', { className: 'bom-empty-title' }, t('emptyTitle')),
    h('div', { className: 'bom-muted' }, t('emptyHint')),
    recentWorkOrders.length
      ? h(
          'div',
          { className: 'bom-work-order-list' },
          recentWorkOrders.map((workOrder) =>
            h('div', { className: 'bom-work-order-item', key: workOrder.id }, h('span', null, workOrder.title || workOrder.id), h('span', null, workOrder.status || '-'))
          )
        )
      : null
  )
}

export function ContractDataView(props) {
  const t = props.t
  const data = props.data || {}
  const items = data.items || []
  const summary = data.summary || {}
  const page = summary.page || 1
  const pageSize = summary.pageSize || 20
  const total = data.total || 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const selected = items.find((item) => item.id === props.selectedContractId) || items[0] || null

  return h(
    'div',
    { className: 'bom-stack bom-contracts' },
    h(
      'div',
      { className: 'bom-contract-query' },
      h(
        'div',
        { className: 'bom-contract-toolbar' },
        h('input', {
          className: 'xui-input bom-contract-search',
          value: props.search || '',
          placeholder: t('contractSearchPlaceholder'),
          onChange: (event) => props.onSearchChange(event.target.value),
          onKeyDown: (event) => {
            if (event.key === 'Enter') props.onSearch()
          }
        }),
        h(
          'label',
          { className: 'bom-page-size' },
          h('span', null, t('pageSize')),
          h(
            'select',
            {
              className: 'xui-input',
              value: String(pageSize),
              onChange: (event) => props.onPageSize(event.target.value)
            },
            h('option', { value: '10' }, '10'),
            h('option', { value: '20' }, '20'),
            h('option', { value: '50' }, '50')
          )
        ),
        h(
          'button',
          {
            className: 'xui-button xui-button-primary bom-blue',
            onClick: props.onSearch,
            disabled: props.loading
          },
          t('search')
        ),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: props.onReset,
            disabled: props.loading
          },
          t('reset')
        )
      )
    ),
    h(
      'section',
      { className: 'bom-card' },
      h('div', { className: 'bom-card-title' }, t('contractsTitle'), h('span', { className: 'bom-chip' }, t('totalContracts', { count: total }))),
      items.length
        ? h(ContractTable, {
            items,
            selectedId: selected && selected.id,
            t,
            busy: props.busy,
            confirmingAction: props.confirmingAction,
            onSelect: props.onSelect,
            onDeleteContract: props.deleteContract
          })
        : h(
            'div',
            { className: 'bom-empty bom-empty-plain' },
            h('div', { className: 'bom-empty-title' }, t('noContractRows')),
            h('div', { className: 'bom-muted' }, t('noContractRowsHint'))
          ),
      h(
        'div',
        { className: 'bom-pagination' },
        h('span', { className: 'bom-muted' }, t('pageInfo', { page, totalPages, total })),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: () => props.onPage(Math.max(1, page - 1)),
            disabled: props.loading || page <= 1
          },
          t('prevPage')
        ),
        h(
          'button',
          {
            className: 'xui-button',
            onClick: () => props.onPage(Math.min(totalPages, page + 1)),
            disabled: props.loading || page >= totalPages
          },
          t('nextPage')
        )
      )
    ),
    h(ContractDetail, {
      contract: selected,
      t,
      busy: props.busy,
      runAction: props.runAction,
      reparseContract: props.reparseContract,
      deleteContract: props.deleteContract,
      deleteProductLine: props.deleteProductLine,
      confirmingAction: props.confirmingAction,
      openSourceDocument: props.openSourceDocument
    }),
    props.reparseDialog
      ? h(ReparseContractDialog, {
          dialog: props.reparseDialog,
          referencePackageOptions: props.referencePackageOptions || [],
          busy: props.busy,
          t,
          onChange: props.updateReparseDialog,
          onCancel: props.closeReparseContractDialog,
          onSubmit: props.submitReparseContractDialog
        })
      : null
  )
}

export function ContractTable(props) {
  const t = props.t
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap bom-contract-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-contract-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('contractNo')),
          h('th', null, t('buyer')),
          h('th', null, t('seller')),
          h('th', null, t('projectName')),
          h('th', null, t('signedDate')),
          h('th', null, t('documentName')),
          h('th', null, t('status')),
          h('th', null, t('referencePackage')),
          h('th', null, t('productCount')),
          h('th', null, t('updatedAt')),
          h('th', null, t('detail'))
        )
      ),
      h(
        'tbody',
        null,
        props.items.map((row) => {
          const deleteBusyKey = `delete_contract_document:${row.id}`
          const isConfirmingDelete = props.confirmingAction === deleteBusyKey
          return h(
            'tr',
            {
              key: row.id,
              className: row.id === props.selectedId ? 'bom-selected-row' : '',
              onClick: () => props.onSelect(row.id)
            },
            h('td', { className: 'bom-code' }, valueOrDash(row.contractNo)),
            h('td', null, valueOrDash(row.buyer)),
            h('td', null, valueOrDash(row.contract && row.contract.seller)),
            h('td', null, valueOrDash(row.contract && row.contract.projectName)),
            h('td', null, valueOrDash(row.signedDate || (row.contract && row.contract.signedDate))),
            h('td', null, valueOrDash(row.documentName || (row.contract && row.contract.documentName))),
            h('td', null, contractStatus(row.status, t)),
            h('td', null, referenceBindingChip(row, t)),
            h('td', null, row.productCount || 0),
            h('td', null, formatDateTime(row.updatedAt)),
            h(
              'td',
              null,
              h(
                'div',
                { className: 'bom-row-actions' },
                h(
                  'button',
                  {
                    className: 'xui-button xui-button-sm',
                    onClick: (event) => {
                      event.stopPropagation()
                      props.onSelect(row.id)
                    }
                  },
                  t('viewDetails')
                ),
                h(
                  'button',
                  {
                    className: 'xui-button xui-button-sm bom-danger-button',
                    onClick: (event) => {
                      event.stopPropagation()
                      props.onDeleteContract && props.onDeleteContract(row)
                    },
                    disabled: props.busy === deleteBusyKey
                  },
                  isConfirmingDelete ? t('confirmDeleteContractAction') : t('deleteContract')
                )
              )
            )
          )
        })
      )
    )
  )
}

function referenceBindingChip(contract, t) {
  if (!contract) {
    return '-'
  }
  const mode = contract.referenceBindingMode || (contract.contract && contract.contract.referenceBindingMode)
  const status = contract.referenceBindingStatus || (contract.contract && contract.contract.referenceBindingStatus)
  const packageCode = contract.referencePackageCode || (contract.contract && contract.contract.referencePackageCode)
  const version = contract.referencePackageVersion || (contract.contract && contract.contract.referencePackageVersion)
  const label =
    mode === 'uploaded_sources'
      ? t('uploadedSources')
      : packageCode
        ? [packageCode, version].filter(Boolean).join(' ')
        : status
          ? t(`referenceBindingStatus_${status}`) || status
          : t('referencePackageUnbound')
  const className =
    status === 'resolved'
      ? 'bom-chip bom-reference-chip resolved'
      : status === 'ambiguous' || status === 'missing'
        ? 'bom-chip bom-reference-chip warning'
        : 'bom-chip bom-reference-chip'
  return h(
    'span',
    {
      className,
      title: contract.referenceBindingReason || (contract.contract && contract.contract.referenceBindingReason) || ''
    },
    label
  )
}

function referenceBindingText(contract, t) {
  if (!contract) return '-'
  const mode = contract.referenceBindingMode || (contract.contract && contract.contract.referenceBindingMode)
  const packageCode = contract.referencePackageCode || (contract.contract && contract.contract.referencePackageCode)
  const version = contract.referencePackageVersion || (contract.contract && contract.contract.referencePackageVersion)
  const name = contract.referencePackageName || (contract.contract && contract.contract.referencePackageName)
  if (mode === 'uploaded_sources') {
    return t('uploadedSources')
  }
  if (packageCode) {
    return [packageCode, version, name].filter(Boolean).join(' / ')
  }
  return t('referencePackageUnbound')
}

function referenceBindingStatusText(contract, t) {
  if (!contract) return '-'
  const status = contract.referenceBindingStatus || (contract.contract && contract.contract.referenceBindingStatus)
  const reason = contract.referenceBindingReason || (contract.contract && contract.contract.referenceBindingReason)
  return [status ? t(`referenceBindingStatus_${status}`) || status : '-', reason].filter(Boolean).join(' - ')
}

function hasSupplementalSourceDocuments(sourceDocuments) {
  return (sourceDocuments || []).some((document) => {
    if (document.role && document.role !== 'contract') {
      return true
    }
    const text = [document.name, document.mimeType, document.textDigest].filter(Boolean).join(' ').toLowerCase()
    return /technical|agreement|drawing|image|diagram|datasheet|spec|协议|技术|图纸|图片|图像|数据表|规范|要求/.test(text)
  })
}

function formatReferencePackageOption(option) {
  if (!option) return '-'
  return [option.packageCode, option.version, option.customerName || option.projectNo || option.name]
    .filter(Boolean)
    .join(' / ')
}

export function ReparseContractDialog(props) {
  const dialog = props.dialog || {}
  const contract = dialog.contract || {}
  const t = props.t
  const sourceDocuments = contract.sourceDocuments || (contract.contract && contract.contract.sourceDocuments) || []
  const hasSupplementalSources = hasSupplementalSourceDocuments(sourceDocuments)
  const selectedPackageId = dialog.referencePackageId || ''
  const selectedPackage = (props.referencePackageOptions || []).find((item) => item.id === selectedPackageId) || null
  const busyKey = `reparse_contract_document:${contract.id || 'contract'}`
  const isBusy = props.busy === busyKey
  const requiresPackage = !hasSupplementalSources
  const canSubmit = Boolean(contract.id) && (!requiresPackage || selectedPackageId)
  return h(
    'div',
    { className: 'bom-detail-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onCancel }),
    h(
      'aside',
      {
        className: 'bom-detail-drawer bom-reparse-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('reparseSettings')
      },
      h(
        'div',
        { className: 'bom-detail-head' },
        h(
          'div',
          { className: 'bom-product-technical-title' },
          h('div', { className: 'bom-card-title' }, t('reparseSettings')),
          h('div', { className: 'bom-muted' }, [contract.contractNo, contract.documentName || (contract.contract && contract.contract.documentName)].filter(Boolean).join(' / ') || '-')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'xui-button',
            onClick: props.onCancel,
            disabled: isBusy
          },
          t('close')
        )
      ),
      h(
        'div',
        { className: 'bom-detail-body bom-reparse-dialog-body' },
        h(
          'div',
          { className: requiresPackage && !selectedPackageId ? 'bom-warning-list' : 'bom-learning' },
          requiresPackage
            ? selectedPackageId
              ? t('contractOnlyReferenceSelected')
              : t('contractOnlyReferenceRequired')
            : t('uploadedSourcesCanReparse')
        ),
        h(
          'div',
          { className: 'bom-fields bom-reparse-fields' },
          field(t('currentReferencePackage'), referenceBindingText(contract, t)),
          field(t('referenceBindingStatus'), referenceBindingStatusText(contract, t)),
          field(t('sourceDocuments'), sourceDocuments.length ? String(sourceDocuments.length) : '-'),
          field(t('selectedReferencePackage'), selectedPackage ? formatReferencePackageOption(selectedPackage) : '-')
        ),
        h(
          'label',
          { className: 'bom-reparse-select-field' },
          h('span', null, t('selectReferencePackage')),
          h(
            'select',
            {
              className: 'xui-input',
              value: selectedPackageId,
              onChange: (event) => props.onChange && props.onChange({
                referencePackageId: event.target.value,
                forceReferencePackage: Boolean(event.target.value)
              }),
              disabled: isBusy
            },
            h('option', { value: '' }, props.referencePackageOptions && props.referencePackageOptions.length ? t('noReferencePackageOverride') : t('noReferencePackages')),
            (props.referencePackageOptions || []).map((option) =>
              h('option', { key: option.id, value: option.id }, formatReferencePackageOption(option))
            )
          )
        ),
        h(
          'label',
          { className: 'bom-checkbox-row' },
          h('input', {
            type: 'checkbox',
            checked: Boolean(dialog.forceReferencePackage),
            onChange: (event) => props.onChange && props.onChange({ forceReferencePackage: Boolean(event.target.checked) }),
            disabled: isBusy || !selectedPackageId
          }),
          h('span', null, t('forceReferencePackage'))
        ),
        h(
          'div',
          { className: 'bom-dialog-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button',
              onClick: props.onCancel,
              disabled: isBusy
            },
            t('cancel')
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'xui-button xui-button-primary bom-blue',
              onClick: () => props.onSubmit && props.onSubmit(dialog),
              disabled: isBusy || !canSubmit
            },
            isBusy ? t('reparsingContract') : t('confirmReparse')
          )
        )
      )
    )
  )
}

export function ContractDetail(props) {
  const contract = props.contract
  const t = props.t
  const contractIdentity = contract && (contract.id || contract.contractNo || '')
  const [technicalDetailProduct, setTechnicalDetailProduct] = React.useState(null)
  React.useEffect(() => {
    setTechnicalDetailProduct(null)
  }, [contractIdentity])
  if (!contract) {
    return h(
      'section',
      { className: 'bom-card bom-empty' },
      h('div', { className: 'bom-empty-title' }, t('noContractSelected'))
    )
  }
  const info = contract.contract || {}
  const products = contract.products || []
  const sourceDocuments = contract.sourceDocuments || info.sourceDocuments || []
  const technicalAttributes = contract.technicalAttributes || collectProductTechnicalAttributes(products)
  const technicalDifferences = contract.technicalDifferences || collectProductTechnicalDifferences(products)
  const productsWithTechnicalData = attachTechnicalDataToProductRows(products, technicalAttributes, technicalDifferences)
  const reparseJob = contract.reparseJob || null
  const isReparseRunning = reparseJob && (reparseJob.status === 'running' || reparseJob.status === 'queued')
  const isReparsing = props.busy === `reparse_contract_document:${contract.id || 'contract'}` || isReparseRunning
  const isDeleting = props.busy === `delete_contract_document:${contract.id || 'contract'}`
  const isConfirmingContractDelete = props.confirmingAction === `delete_contract_document:${contract.id || 'contract'}`
  return h(
    'section',
    { className: 'bom-card bom-contract-detail' },
    h(
      'div',
      { className: 'bom-card-title bom-card-title-actions' },
      h('span', null, t('contractProducts')),
      h('span', { className: 'bom-chip' }, t('totalCount', { count: products.length })),
      contract.status ? h('span', { className: `bom-chip bom-contract-status ${contract.status}` }, `${t('status')}: ${t(contract.status) || contract.status}`) : null,
      h('span', { className: 'bom-chip' }, `${t('technicalAttributes')}: ${technicalAttributes.length}`),
      h('span', { className: technicalDifferenceChipClass(technicalDifferences.length) }, `${t('technicalDifferences')}: ${technicalDifferences.length}`),
      reparseJob
        ? h('span', { className: `bom-chip bom-reparse-chip ${reparseJob.status || ''}` }, `${t('reparseStatus')}: ${reparseJob.status || '-'}`)
        : null,
      h(
        'div',
        { className: 'bom-card-actions' },
        h(
          'button',
          {
            className: 'xui-button xui-button-sm',
            onClick: () => props.reparseContract && props.reparseContract(contract),
            disabled: !contract.id || isReparsing || isDeleting
          },
          isReparsing ? t('reparsingContract') : t('reparseContract')
        ),
        h(
          'button',
          {
            className: 'xui-button xui-button-sm bom-danger-button',
            onClick: () => props.deleteContract && props.deleteContract(contract),
            disabled: !contract.id || isDeleting
          },
          isDeleting ? t('deleting') : isConfirmingContractDelete ? t('confirmDeleteContractAction') : t('deleteContract')
        )
      )
    ),
    h(
      'div',
      { className: 'bom-fields bom-contract-fields' },
      field(t('contractNo'), contract.contractNo || info.contractNo || '-'),
      field(t('buyer'), contract.buyer || info.buyer || '-'),
      field(t('seller'), info.seller || '-'),
      field(t('projectName'), info.projectName || '-'),
      field(t('endCustomer'), info.endCustomer || '-'),
      field(t('signedDate'), contract.signedDate || info.signedDate || '-'),
      field(t('documentName'), contract.documentName || info.documentName || '-'),
      field(t('referencePackage'), referenceBindingText(contract, t)),
      field(t('referenceBindingStatus'), referenceBindingStatusText(contract, t)),
      field(t('updatedAt'), formatDateTime(contract.updatedAt))
    ),
    h(SourceDocumentList, {
      contract,
      documents: sourceDocuments,
      t,
      busy: props.busy,
      onOpenDocument: props.openSourceDocument
    }),
    h(ContractProductTable, {
      contract,
      products: productsWithTechnicalData,
      t,
      busy: props.busy,
      disableDelete: isReparsing || isDeleting,
      confirmingAction: props.confirmingAction,
      runAction: props.runAction,
      onDeleteProductLine: props.deleteProductLine,
      onInspectProductLine: setTechnicalDetailProduct
    }),
    technicalDetailProduct
      ? h(ProductLineTechnicalDrawer, {
          product: technicalDetailProduct,
          contract,
          t,
          busy: props.busy,
          runAction: props.runAction,
          openSourceDocument: props.openSourceDocument,
          onClose: () => setTechnicalDetailProduct(null)
        })
      : null,
    h(
      'details',
      { className: 'bom-contract-json' },
      h('summary', null, t('rawContractJson')),
      h('pre', null, JSON.stringify({ contract: info, products: productsWithTechnicalData, sourceDocuments, technicalAttributes, technicalDifferences }, null, 2))
    )
  )
}

export function SourceDocumentList(props) {
  const documents = props.documents || []
  const t = props.t
  if (!documents.length) {
    return null
  }
  return h(
    'div',
    { className: 'bom-contract-source-docs' },
    h('div', { className: 'bom-subsection-title' }, t('sourceDocuments')),
    h(
      'div',
      { className: 'bom-chip-list' },
      documents.map((doc, index) => {
        const label = formatSourceDocumentLabel(doc)
        const key = `${doc.fileAssetId || doc.fileId || doc.storageFileId || doc.name || doc.role || index}`
        const canOpen = hasSourceDocumentFileRef(doc) && props.onOpenDocument
        const isOpening = props.busy === sourceDocumentBusyKey(props.contract || {}, doc, index)
        if (!canOpen) {
          return h(
            'span',
            {
              key,
              className: 'bom-chip bom-source-doc-chip bom-source-doc-chip-disabled',
              title: t('sourceDocumentUnavailable')
            },
            label
          )
        }
        return h(
          'button',
          {
            key,
            type: 'button',
            className: 'bom-chip bom-source-doc-chip',
            title: isOpening ? t('openingSourceDocument') : t('openSourceDocument'),
            'aria-label': `${t('openSourceDocument')}: ${label}`,
            'aria-busy': isOpening ? 'true' : undefined,
            disabled: isOpening,
            onClick: () => props.onOpenDocument(props.contract, doc, index)
          },
          label
        )
      })
    )
  )
}

export function ContractProductTable(props) {
  const t = props.t
  const products = props.products || []
  const bodyRows = products.map((row, index) => {
    const rowKey = `${row.lineNo || index}:${row.model || ''}`
    const attributes = row.technicalAttributes || []
    const differences = row.technicalDifferences || []
    const lineNo = row.lineNo || index + 1
    const deleteBusyKey = `delete_contract_product_line:${props.contract && props.contract.id}:${lineNo}`
    const deleteDisabled = props.disableDelete || props.busy === deleteBusyKey
    const isConfirmingDelete = props.confirmingAction === deleteBusyKey
    const productWithLineNo = { ...row, lineNo }
    return h(
      'tr',
      {
        key: rowKey,
        className: 'bom-contract-product-row bom-product-row-clickable',
        tabIndex: 0,
        title: t('openTechnicalDetails'),
        onClick: () => props.onInspectProductLine && props.onInspectProductLine(productWithLineNo),
        onKeyDown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            props.onInspectProductLine && props.onInspectProductLine(productWithLineNo)
          }
        }
      },
      h('td', null, valueOrDash(lineNo)),
      h('td', { className: 'bom-code' }, valueOrDash(row.model || row.productName)),
      h('td', null, valueOrDash(row.frameSize)),
      h('td', null, valueOrDash(row.capacityKw || row.power)),
      h('td', null, valueOrDash(row.poles)),
      h('td', null, valueOrDash(row.voltage)),
      h('td', null, valueOrDash(row.quantity)),
      h('td', null, valueOrDash(row.deliveryDate)),
      h('td', { className: 'bom-product-count-cell' }, h('span', { className: 'bom-chip' }, attributes.length)),
      h('td', { className: 'bom-product-count-cell' }, h('span', { className: technicalDifferenceChipClass(differences.length) }, differences.length)),
      h('td', null, clippedText(row.remark)),
      h(
        'td',
        null,
        h(
          'button',
          {
            type: 'button',
            className: isConfirmingDelete
              ? 'xui-button xui-button-sm bom-danger-button'
              : 'xui-button xui-button-sm bom-subtle-danger-button',
            onClick: (event) => {
              event.stopPropagation()
              props.onDeleteProductLine && props.onDeleteProductLine(props.contract, productWithLineNo)
            },
            disabled: deleteDisabled
          },
          props.busy === deleteBusyKey
            ? t('deleting')
            : isConfirmingDelete
              ? t('confirmRemoveProductLine')
              : t('deleteProductLine')
        )
      )
    )
  })
  return h(
    'div',
    { className: 'xui-table-wrap bom-table-wrap bom-contract-product-table-wrap' },
    h(
      'table',
      { className: 'xui-table bom-table bom-contract-product-table' },
      h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', null, t('lineNo')),
          h('th', null, t('model')),
          h('th', null, t('frameSize')),
          h('th', null, t('capacityKw')),
          h('th', null, t('poles')),
          h('th', null, t('voltage')),
          h('th', null, t('quantity')),
          h('th', null, t('deliveryDate')),
          h('th', null, t('technicalAttributes')),
          h('th', null, t('technicalDifferences')),
          h('th', null, t('remark')),
          h('th', null, t('actions'))
        )
      ),
      h(
        'tbody',
        null,
        products.length
          ? bodyRows
          : h('tr', null, h('td', { colSpan: 12, className: 'bom-empty-inline' }, '-'))
      )
    )
  )
}

export function ProductLineTechnicalDrawer(props) {
  const product = props.product || {}
  const attributes = product.technicalAttributes || []
  const differences = product.technicalDifferences || []
  const t = props.t
  const contract = props.contract || {}
  return h(
    'div',
    { className: 'bom-detail-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'aside',
      {
        className: 'bom-detail-drawer bom-product-technical-drawer',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('productTechnicalDetailTitle')
      },
      h(
        'div',
        { className: 'bom-detail-head' },
        h(
          'div',
          { className: 'bom-product-technical-title' },
          h('div', { className: 'bom-card-title' }, t('productTechnicalDetailTitle')),
          h('div', { className: 'bom-muted' }, [product.lineNo ? `${t('productLine')} ${product.lineNo}` : '', productTitle(product)].filter(Boolean).join(' / ') || '-')
        ),
        h('button', { type: 'button', className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-detail-body bom-product-technical-drawer-body' },
        h(
          'section',
          { className: 'bom-card bom-product-technical-section' },
          h('div', { className: 'bom-card-title' }, t('contractProducts')),
          h(
            'div',
            { className: 'bom-fields bom-product-technical-fields' },
            field(t('lineNo'), valueOrDash(product.lineNo)),
            field(t('model'), valueOrDash(product.model || product.productName)),
            field(t('frameSize'), valueOrDash(product.frameSize)),
            field(t('capacityKw'), valueOrDash(product.capacityKw || product.power)),
            field(t('poles'), valueOrDash(product.poles)),
            field(t('voltage'), valueOrDash(product.voltage)),
            field(t('quantity'), valueOrDash(product.quantity)),
            field(t('deliveryDate'), valueOrDash(product.deliveryDate))
          ),
          product.remark
            ? h(
                'div',
                { className: 'bom-product-technical-remark' },
                h('div', { className: 'bom-field-label' }, t('remark')),
                h('div', { className: 'bom-field-value' }, expandableText(product.remark, 160))
              )
            : null
        ),
        h(ProductTechnicalDetails, {
          attributes,
          differences,
          contract,
          t,
          busy: props.busy,
          runAction: props.runAction,
          onOpenDocument: props.openSourceDocument
        })
      )
    )
  )
}

export function ProductTechnicalDetails(props) {
  const attributes = props.attributes || []
  const differences = props.differences || []
  const t = props.t
  return h(
    'section',
    { className: 'bom-product-technical-details' },
    h(
      'div',
      { className: 'bom-product-technical-summary' },
      h('span', { className: 'bom-chip' }, `${t('technicalAttributes')}: ${attributes.length}`),
      h('span', { className: technicalDifferenceChipClass(differences.length) }, `${t('technicalDifferences')}: ${differences.length}`)
    ),
    h(
      'div',
      { className: 'bom-product-technical-grid' },
      h(ProductTechnicalAttributeTable, {
        attributes,
        contract: props.contract,
        t,
        onOpenDocument: props.onOpenDocument
      }),
      h(ProductTechnicalDifferenceTable, {
        differences,
        contract: props.contract,
        t,
        busy: props.busy,
        runAction: props.runAction,
        onOpenDocument: props.onOpenDocument
      })
    )
  )
}

export function ProductTechnicalAttributeTable(props) {
  const t = props.t
  const attributes = props.attributes || []
  const sourceDocuments = contractSourceDocuments(props.contract)
  return h(
    'div',
    { className: 'bom-product-subtable' },
    h('div', { className: 'bom-product-subtable-title' }, t('technicalAttributes')),
    attributes.length
      ? h(
          'table',
          { className: 'xui-table bom-table bom-technical-subtable' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, t('attributeKey')),
              h('th', null, t('attributeValue')),
              h('th', null, t('attributeSource')),
              h('th', null, t('confidence')),
              h('th', null, t('attributeEvidence'))
            )
          ),
          h(
            'tbody',
            null,
            attributes.map((row, index) =>
              h(
                'tr',
                { key: row.id || `${row.key}:${index}` },
                h('td', null, valueOrDash(row.label || row.key)),
                h('td', null, valueOrDash(row.value || row.normalizedValue)),
                h('td', null, sourceLocationList([row], {
                  contract: props.contract,
                  sourceDocuments,
                  t,
                  onOpenDocument: props.onOpenDocument
                })),
                h('td', null, row.confidence == null ? '-' : confidenceBar(row.confidence)),
                h('td', { className: 'bom-long-cell' }, expandableText(row.evidenceText, 56))
              )
            )
          )
        )
      : h('div', { className: 'bom-empty-inline' }, t('noTechnicalAttributes'))
  )
}

export function ProductTechnicalDifferenceTable(props) {
  const t = props.t
  const differences = props.differences || []
  const sourceDocuments = contractSourceDocuments(props.contract)
  return h(
    'div',
    { className: 'bom-product-subtable' },
    h('div', { className: 'bom-product-subtable-title' }, t('technicalDifferences')),
    differences.length
      ? h(
          'table',
          { className: 'xui-table bom-table bom-difference-subtable' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, t('differenceType')),
              h('th', null, t('attributeKey')),
              h('th', null, t('remarkValue')),
              h('th', null, t('agreementValue')),
              h('th', null, t('suggestion')),
              h('th', null, t('status')),
              h('th', null, t('reviewAction'))
            )
          ),
          h(
            'tbody',
            null,
            differences.map((row, index) => {
              const busyKey = props.busy === `review_contract_technical_difference:${row.id}`
              return h(
                'tr',
                { key: row.id || `${row.attributeKey}:${index}` },
                h('td', null, valueOrDash(row.differenceType)),
                h('td', null, valueOrDash(row.label || row.attributeKey)),
                h('td', { className: 'bom-long-cell' }, expandableText(row.remarkValue, 42)),
                h('td', { className: 'bom-long-cell' }, h(
                  'div',
                  { className: 'bom-agreement-source-cell' },
                  expandableText(row.agreementValue, 42),
                  sourceLocationList(row.agreementAttributes || [], {
                    contract: props.contract,
                    sourceDocuments,
                    t,
                    onOpenDocument: props.onOpenDocument,
                    empty: null
                  })
                )),
                h('td', { className: 'bom-long-cell' }, expandableText(row.suggestion, 58)),
                h('td', null, contractTechnicalDifferenceStatus(row.status, t)),
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { className: 'bom-inline-actions' },
                    h(
                      'button',
                      {
                        className: 'xui-button xui-button-sm',
                        onClick: () => props.runAction && props.runAction('review_contract_technical_difference', row.id, { status: 'confirmed' }),
                        disabled: !row.id || busyKey
                      },
                      t('confirmDifference')
                    ),
                    h(
                      'button',
                      {
                        className: 'xui-button xui-button-sm',
                        onClick: () => props.runAction && props.runAction('review_contract_technical_difference', row.id, { status: 'ignored' }),
                        disabled: !row.id || busyKey
                      },
                      t('ignoreDifference')
                    ),
                    h(
                      'button',
                      {
                        className: 'xui-button xui-button-sm',
                        onClick: () => props.runAction && props.runAction('review_contract_technical_difference', row.id, { status: 'needs_correction' }),
                        disabled: !row.id || busyKey
                      },
                      t('markCorrection')
                    )
                  )
                )
              )
            })
          )
        )
      : h('div', { className: 'bom-empty-inline' }, t('noTechnicalDifferences'))
  )
}

function contractTechnicalDifferenceStatus(status, t) {
  if (!status) {
    return valueOrDash(status)
  }
  const key = `contractTechnicalDifferenceStatus_${status}`
  const label = t(key)
  return label === key ? valueOrDash(status) : label
}

function contractSourceDocuments(contract) {
  const info = contract && contract.contract
  return (contract && contract.sourceDocuments) || (info && info.sourceDocuments) || []
}

function sourceLocationList(sources, options) {
  const sourceItems = (sources || []).filter(hasSourceLocation)
  if (!sourceItems.length) {
    return options.empty === null
      ? null
      : h('span', { className: 'bom-muted' }, options.empty || '-')
  }
  return h(
    'div',
    { className: 'bom-source-location-list' },
    sourceItems.map((source, index) => sourceLocationItem(source, options, index))
  )
}

function sourceLocationItem(source, options, index) {
  const match = findSourceDocument(source, options.sourceDocuments)
  const document = match && match.document
  const label = sourceLocationLabel(source, document, options.t)
  const title = sourceLocationTitle(source, document, options.t)
  const canOpen = document && hasSourceDocumentFileRef(document) && options.contract && options.onOpenDocument
  if (!canOpen) {
    return h('span', { key: `source:${index}`, className: 'bom-source-location', title }, label)
  }
  const openDocument = Object.assign({}, document, {
    page: source.page,
    sourceLocation: source.sourceLocation,
    evidenceText: source.evidenceText
  })
  return h(
    'button',
    {
      key: `source:${index}`,
      type: 'button',
      className: 'bom-source-location bom-source-location-button',
      title,
      onClick: () => options.onOpenDocument(options.contract, openDocument, match.index)
    },
    label
  )
}

function hasSourceLocation(source) {
  return Boolean(source && (source.sourceDocumentName || source.sourceRole || source.page || source.sourceLocation || source.evidenceText))
}

function sourceLocationLabel(source, document, t) {
  const documentName = source.sourceDocumentName || sourceDocumentName(document)
  const parts = [
    documentName || sourceRoleLabel(source.sourceRole, t),
    source.page ? `p.${source.page}` : null,
    source.sourceLocation
  ].filter(Boolean)
  return parts.length ? parts.join(' / ') : '-'
}

function sourceLocationTitle(source, document, t) {
  const lines = [
    `${t('sourceDocument')}: ${source.sourceDocumentName || sourceDocumentName(document) || '-'}`,
    `${t('sourceRole')}: ${sourceRoleLabel(source.sourceRole || (document && document.role), t)}`,
    `${t('page')}: ${source.page || '-'}`,
    `${t('sourceLocation')}: ${source.sourceLocation || '-'}`,
    source.evidenceText ? `${t('attributeEvidence')}: ${source.evidenceText}` : null
  ].filter(Boolean)
  return lines.join('\n')
}

function findSourceDocument(source, documents) {
  const list = documents || []
  if (!list.length) {
    return null
  }
  const sourceName = normalizeSourceName(source.sourceDocumentName)
  const role = source.sourceRole
  let index = sourceName
    ? list.findIndex((doc) => normalizeSourceName(sourceDocumentName(doc)) === sourceName)
    : -1
  if (index < 0 && sourceName) {
    index = list.findIndex((doc) => normalizeSourceName(sourceDocumentName(doc)).includes(sourceName) || sourceName.includes(normalizeSourceName(sourceDocumentName(doc))))
  }
  if (index < 0 && role) {
    index = list.findIndex((doc) => doc && doc.role === role)
  }
  if (index < 0) {
    return null
  }
  return {
    index,
    document: list[index]
  }
}

function sourceDocumentName(document) {
  return document && (document.name || document.fileName || document.sourceDocumentName || document.documentName)
}

function normalizeSourceName(value) {
  return String(value || '').trim().toLowerCase()
}

function sourceRoleLabel(role, t) {
  if (!role) {
    return '-'
  }
  const key = `sourceRole_${role}`
  const label = t(key)
  return label === key ? role : label
}

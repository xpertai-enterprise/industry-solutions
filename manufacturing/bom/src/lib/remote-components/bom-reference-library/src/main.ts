import { defineRemoteMessages, getRemoteMessages, normalizeRemoteLocale } from '../../i18n'

declare global {
  interface Window {
    React: any
    ReactDOM: any
    XpertRemoteUI?: {
      applyTheme?: (theme: any) => void
    }
    __referenceLibrarySetContext?: (context: any) => void
    __referenceLibraryHandleHostEvent?: (event: any) => void
  }
}

const React: any = window.React
const ReactDOM: any = window.ReactDOM
const h: (...args: any[]) => any = React.createElement
const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
let instanceId = null
let requestSequence = 0
const pending = new Map()
let lastNotification = null

const I18N = defineRemoteMessages({
  'zh-Hans': {
    title: '技术协议资料库',
    subtitle: '管理长期复用的技术协议资料包、结构化要求、证据和知识库索引',
    loading: '正在加载资料库数据...',
    loadFailed: '加载失败',
    actionFailed: '操作失败',
    operationDone: '操作已完成',
    packages: '资料包',
    documents: '文件清单',
    requirements: '结构化要求',
    evidence: '证据',
    index: '索引状态',
    comparisons: '合同对照',
    empty: '暂无资料库记录。',
    choosePackageFirst: '请先打开一个资料包。',
    refresh: '刷新',
    uploadPackage: '上传资料包',
    uploadKnowledgebase: '上传目标知识库',
    openPackage: '打开',
    backToPackages: '返回资料包',
    currentPackage: '当前资料包',
    chooseFile: '选择文件',
    selectedFile: '已选择：{{name}}',
    noFile: '未选择文件',
    uploading: '上传中...',
    uploadDone: '资料包已导入知识库',
    packageCode: '资料包',
    version: '版本',
    status: '状态',
    active: '启用',
    sourceDocumentCount: '文件数',
    requirementCount: '要求数',
    confirmedRequirementCount: '已确认',
    actions: '操作',
    activate: '启用',
    reindex: '重建索引',
    configureKnowledgebase: '配置知识库',
    bindProductProfile: '绑定画像',
    changeKnowledgebaseTitle: '配置资料包知识库',
    changeKnowledgebaseDescription: '为该资料包选择长期保存、检索和索引使用的知识库。',
    changeProductProfileTitle: '绑定资料包 BOM 画像',
    changeProductProfileDescription: '为该技术协议资料包选择用于属性识别和 PBOM 检索评分的 BOM 画像。',
    currentKnowledgebase: '当前知识库',
    currentProductProfile: '当前画像',
    newKnowledgebase: '新知识库',
    newProductProfile: '新画像',
    notConfigured: '未配置',
    productProfileNotBound: '未绑定',
    knowledgebaseChangeWarning:
      '更改后不会移动已入库的知识库文档；后续检索和结构化要求重建索引会使用新的资料包知识库。请确认资料包与知识库对应关系正确。',
    productProfileBindingWarning: '绑定后，流程总览会通过“合同 -> 协议资料包 -> BOM 画像”的关系识别属性画像可用状态。',
    confirmChangeKnowledgebase: '确认更改',
    confirmBindProductProfile: '确认绑定',
    changingKnowledgebase: '保存中...',
    bindingProductProfile: '保存中...',
    productProfileBound: 'BOM画像已绑定到资料包',
    preview: '预览',
    openingPreview: '打开中...',
    reparse: '重新解析',
    confirm: '确认',
    discard: '废弃',
    delete: '删除',
    confirmDelete: '确认删除',
    cancel: '取消',
    confirmDeletePackage: '确定删除该资料包及其文件、要求、证据、合同对照和知识库索引吗？',
    confirmDeleteDocument: '确定删除该文件及其知识库文档、解析 chunks 和关联要求吗？',
    confirmDeleteRequirement: '确定删除该结构化要求及其证据、适用范围和索引 chunk 吗？',
    fileName: '文件名',
    role: '角色',
    pages: '页数',
    parseStatus: '解析',
    updatedAt: '更新时间',
    requirementKey: '要求编号',
    category: '分类',
    content: '内容',
    sourceDocument: '来源文件',
    page: '页码',
    confidence: '置信度',
    evidenceText: '证据文本',
    indexStatus: '索引状态',
    knowledgebase: '知识库',
    indexedAt: '索引时间',
    contractNo: '合同编号',
    lineNo: '行号',
    rationale: '判断依据',
    selectKnowledgebase: '选择知识库',
    selectProductProfile: '选择BOM画像',
    noKnowledgebase: '当前 Agent 未连接知识库',
    noProductProfile: '暂无可用 BOM 画像',
    packageKnowledgebaseRequired: '请先为该资料包配置知识库',
    sourceDocumentOpenFailed: '资料文件预览失败',
    sourceDocumentUnavailable: '暂无可预览文件引用',
    yes: '是',
    no: '否',
    role_contract: '合同',
    role_purchase_order: '采购订单',
    role_production_order: '报产单',
    role_technical_spec: '技术规范',
    role_datasheet: '数据表',
    role_drawing: '图纸',
    role_inspection: '检查/检验',
    role_certificate: '证书',
    role_other: '其他',
    parseStatus_not_linked: '未入库',
    parseStatus_pending: '待解析',
    parseStatus_processing: '解析中',
    parseStatus_parsed: '已解析',
    parseStatus_failed: '解析失败',
    parseStatus_cancelled: '已取消',
    parseStatus_missing: '文档缺失',
    status_draft: '草稿',
    status_ingesting: '入库中',
    status_reviewing: '审核中',
    status_active: '启用',
    status_archived: '已归档',
    status_failed: '失败',
    status_pending: '待处理',
    status_confirmed: '已确认',
    status_discarded: '已废弃',
    status_indexed: '已索引',
    status_satisfied: '已满足',
    status_conflict: '冲突',
    status_missing: '缺失',
    status_needs_review: '需复核',
    status_not_applicable: '不适用'
  },
  'en-US': {
    title: 'Technical Agreement Library',
    subtitle:
      'Manage reusable technical agreement packages, structured requirements, evidence, and knowledgebase indexes',
    loading: 'Loading technical agreement library...',
    loadFailed: 'Load failed',
    actionFailed: 'Action failed',
    operationDone: 'Operation completed',
    packages: 'Packages',
    documents: 'Source Documents',
    requirements: 'Requirements',
    evidence: 'Evidence',
    index: 'Index Status',
    comparisons: 'Contract Comparisons',
    empty: 'No technical agreement library records.',
    choosePackageFirst: 'Open a technical agreement package first.',
    refresh: 'Refresh',
    uploadPackage: 'Upload Package',
    uploadKnowledgebase: 'Upload target Knowledgebase',
    openPackage: 'Open',
    backToPackages: 'Back to Packages',
    currentPackage: 'Current Package',
    chooseFile: 'Choose File',
    selectedFile: 'Selected: {{name}}',
    noFile: 'No file selected',
    uploading: 'Uploading...',
    uploadDone: 'Reference package was imported into the Knowledgebase',
    packageCode: 'Package',
    version: 'Version',
    status: 'Status',
    active: 'Active',
    sourceDocumentCount: 'Files',
    requirementCount: 'Requirements',
    confirmedRequirementCount: 'Confirmed',
    actions: 'Actions',
    activate: 'Activate',
    reindex: 'Reindex',
    configureKnowledgebase: 'Configure KB',
    bindProductProfile: 'Bind Profile',
    changeKnowledgebaseTitle: 'Configure Package Knowledgebase',
    changeKnowledgebaseDescription: 'Choose the knowledgebase used for long-term package storage, recall, and indexes.',
    changeProductProfileTitle: 'Bind Package BOM Profile',
    changeProductProfileDescription: 'Choose the BOM profile used by this reference package for attribute recognition and PBOM recall scoring.',
    currentKnowledgebase: 'Current Knowledgebase',
    currentProductProfile: 'Current Profile',
    newKnowledgebase: 'New Knowledgebase',
    newProductProfile: 'New Profile',
    notConfigured: 'Not configured',
    productProfileNotBound: 'Not bound',
    knowledgebaseChangeWarning:
      'Changing this does not move existing knowledgebase documents. Future recall and structured requirement reindexing will use the new package knowledgebase. Confirm the package-to-knowledgebase relationship carefully.',
    productProfileBindingWarning:
      'After binding, the process overview resolves profile readiness through Contract -> Reference Package -> BOM Profile.',
    confirmChangeKnowledgebase: 'Confirm Change',
    confirmBindProductProfile: 'Confirm Bind',
    changingKnowledgebase: 'Saving...',
    bindingProductProfile: 'Saving...',
    productProfileBound: 'BOM profile bound to reference package',
    preview: 'Preview',
    openingPreview: 'Opening...',
    reparse: 'Reparse',
    confirm: 'Confirm',
    discard: 'Discard',
    delete: 'Delete',
    confirmDelete: 'Confirm delete',
    cancel: 'Cancel',
    confirmDeletePackage:
      'Delete this package and its source files, requirements, evidence, comparisons, and indexes?',
    confirmDeleteDocument:
      'Delete this source document, its knowledgebase document, chunks, and linked requirements?',
    confirmDeleteRequirement: 'Delete this structured requirement, evidence, applicability, and index chunk?',
    fileName: 'File Name',
    role: 'Role',
    pages: 'Pages',
    parseStatus: 'Parse',
    updatedAt: 'Updated At',
    requirementKey: 'Requirement Key',
    category: 'Category',
    content: 'Content',
    sourceDocument: 'Source Document',
    page: 'Page',
    confidence: 'Confidence',
    evidenceText: 'Evidence Text',
    indexStatus: 'Index Status',
    knowledgebase: 'Knowledgebase',
    indexedAt: 'Indexed At',
    contractNo: 'Contract No.',
    lineNo: 'Line',
    rationale: 'Rationale',
    selectKnowledgebase: 'Select Knowledgebase',
    selectProductProfile: 'Select BOM profile',
    noKnowledgebase: 'No knowledgebase is connected to this Agent',
    noProductProfile: 'No BOM product profile is available',
    packageKnowledgebaseRequired: 'Configure a knowledgebase for this package first',
    sourceDocumentOpenFailed: 'Failed to preview source document',
    sourceDocumentUnavailable: 'No previewable file reference',
    yes: 'Yes',
    no: 'No',
    role_contract: 'Contract',
    role_purchase_order: 'Purchase Order',
    role_production_order: 'Production Order',
    role_technical_spec: 'Technical Spec',
    role_datasheet: 'Datasheet',
    role_drawing: 'Drawing',
    role_inspection: 'Inspection',
    role_certificate: 'Certificate',
    role_other: 'Other',
    parseStatus_not_linked: 'Not linked',
    parseStatus_pending: 'Pending',
    parseStatus_processing: 'Processing',
    parseStatus_parsed: 'Parsed',
    parseStatus_failed: 'Failed',
    parseStatus_cancelled: 'Cancelled',
    parseStatus_missing: 'Missing',
    status_draft: 'Draft',
    status_ingesting: 'Ingesting',
    status_reviewing: 'Reviewing',
    status_active: 'Active',
    status_archived: 'Archived',
    status_failed: 'Failed',
    status_pending: 'Pending',
    status_confirmed: 'Confirmed',
    status_discarded: 'Discarded',
    status_indexed: 'Indexed',
    status_satisfied: 'Satisfied',
    status_conflict: 'Conflict',
    status_missing: 'Missing',
    status_needs_review: 'Needs Review',
    status_not_applicable: 'Not Applicable'
  }
})

function isObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function post(type, body?, transfer?) {
  if (!instanceId && type !== 'ready') return
  window.parent.postMessage(
    Object.assign(
      {
        channel: CHANNEL,
        protocolVersion: VERSION,
        type,
        instanceId
      },
      body || {}
    ),
    '*',
    transfer || []
  )
}

function request(type, body?, transfer?): Promise<any> {
  const requestId = String(++requestSequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    try {
      post(type, Object.assign({ requestId }, body || {}), transfer)
    } catch (error) {
      pending.delete(requestId)
      reject(error)
    }
  })
}

function notify(level, message) {
  if (!message) return
  const now = Date.now()
  if (
    lastNotification &&
    lastNotification.level === level &&
    lastNotification.message === message &&
    now - lastNotification.at < 500
  ) {
    return
  }
  lastNotification = { level, message, at: now }
  post('notify', { level, message })
}

function reportResize() {
  const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, 520)
  post('resize', { height, viewportBound: true })
}

window.addEventListener('message', (event) => {
  const message = event.data
  if (!isObject(message) || message.channel !== CHANNEL || message.protocolVersion !== VERSION) return

  if (message.type === 'init') {
    instanceId = message.instanceId
    const context = {
      manifest: message.manifest,
      payload: message.payload,
      initialQuery: message.initialQuery || {},
      locale: message.locale,
      theme: message.theme
    }
    applyRuntimeContext(context)
    window.__referenceLibrarySetContext && window.__referenceLibrarySetContext(context)
    setTimeout(reportResize, 0)
    return
  }

  if (message.instanceId !== instanceId) return

  if (message.type === 'hostEvent') {
    window.__referenceLibraryHandleHostEvent && window.__referenceLibraryHandleHostEvent(message.event)
    return
  }

  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId)
    pending.delete(message.requestId)
    if (message.type === 'error') {
      item.reject(new Error(message.message || 'Remote request failed'))
    } else {
      item.resolve(message)
    }
  }
})

function applyRuntimeContext(context) {
  const locale = normalizeLocale(context && context.locale)
  document.documentElement.lang = locale
  document.documentElement.dataset.locale = locale
  if (window.XpertRemoteUI && typeof window.XpertRemoteUI.applyTheme === 'function') {
    window.XpertRemoteUI.applyTheme(context && context.theme)
  }
}

function normalizeLocale(locale) {
  return normalizeRemoteLocale(String(locale || ''))
}

function createTranslator(context): (key: any, values?: any) => string {
  const messages = getRemoteMessages(I18N, normalizeLocale(context && context.locale))
  return function translate(key, values?) {
    const template = messages[key] || I18N['en-US'][key] || key
    return String(template).replace(/\{\{(\w+)\}\}/g, function (_match, name) {
      const value = values && values[name]
      return value === undefined || value === null ? '' : String(value)
    })
  }
}

function buildQuery(context, mode?, selectedPackage?) {
  const payload = (context && context.payload) || {}
  const initialQuery = (context && context.initialQuery) || {}
  const viewMode = mode || (initialQuery.parameters && initialQuery.parameters.viewMode) || 'referencePackages'
  const packageParameters =
    viewMode === 'referencePackages' || !selectedPackage
      ? {}
      : compactObject({
          packageId: selectedPackage.id || selectedPackage.packageId,
          packageCode: selectedPackage.packageCode,
          packageVersion: selectedPackage.version || selectedPackage.packageVersion
        })
  return Object.assign({ page: 1, pageSize: 50 }, initialQuery, {
    parameters: Object.assign({}, payload.parameters || {}, initialQuery.parameters || {}, {
      viewMode
    }, packageParameters)
  })
}

function executeAction(actionKey, targetId, input?, parameters?): Promise<any> {
  return request('executeAction', {
    actionKey,
    targetId,
    input,
    parameters
  })
}

function invokeClientCommand(commandKey, payload?): Promise<any> {
  return request('invokeClientCommand', {
    commandKey,
    payload
  })
}

async function toFileMessagePayload(file): Promise<any> {
  if (!file || typeof file.arrayBuffer !== 'function') {
    return { payload: file, transfer: [] }
  }
  const buffer = await file.arrayBuffer()
  return {
    payload: {
      name: file.name,
      type: file.type,
      lastModified: file.lastModified,
      size: file.size,
      buffer
    },
    transfer: [buffer]
  }
}

async function executeFileAction(actionKey, file, input?, parameters?): Promise<any> {
  const filePayload = await toFileMessagePayload(file)
  return request(
    'executeFileAction',
    {
      actionKey,
      file: filePayload.payload,
      input,
      parameters
    },
    filePayload.transfer
  )
}

function ReferenceLibraryApp() {
  const [context, setContext] = React.useState(null)
  const [mode, setMode] = React.useState('referencePackages')
  const [data, setData] = React.useState({ items: [], summary: {}, meta: {} })
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [pendingDelete, setPendingDelete] = React.useState('')
  const [selectedPackage, setSelectedPackage] = React.useState(null)
  const [knowledgebaseId, setKnowledgebaseId] = React.useState('')
  const [knowledgebaseDialog, setKnowledgebaseDialog] = React.useState(null)
  const [productProfileDialog, setProductProfileDialog] = React.useState(null)
  const [selectedFile, setSelectedFile] = React.useState(null)
  const t = createTranslator(context)

  window.__referenceLibrarySetContext = setContext
  window.__referenceLibraryHandleHostEvent = () => {
    void loadData(mode)
  }

  React.useEffect(() => {
    if (!context) return
    const initialParameters = ((context.initialQuery || {}).parameters || {})
    const initialMode = initialParameters.viewMode || 'referencePackages'
    const initialPackage = normalizePackageSelection({
      id: initialParameters.packageId,
      packageCode: initialParameters.packageCode,
      version: initialParameters.packageVersion
    })
    if (initialMode !== 'referencePackages' && initialPackage) {
      setSelectedPackage(initialPackage)
    }
    setMode(initialMode)
    loadData(initialMode, initialPackage)
  }, [context])

  React.useEffect(() => {
    const options = (data.meta || {}).knowledgebaseOptions || []
    setKnowledgebaseId((current) => current || (options[0] && options[0].id) || '')
    reportResize()
  }, [data, loading, busy, mode])

  React.useEffect(() => {
    if (!context || mode !== 'referenceDocuments' || loading || busy) return
    const rows = Array.isArray(data.items) ? data.items : []
    if (!rows.some(isReferenceDocumentProcessing)) return
    const timer = window.setTimeout(() => {
      void loadData('referenceDocuments')
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [context, data, loading, busy, mode, selectedPackage])

  async function loadData(nextMode?, packageOverride?) {
    if (!context) return
    const targetMode = nextMode || mode || 'referencePackages'
    const hasPackageOverride = arguments.length >= 2
    const targetPackage = targetMode === 'referencePackages' ? null : hasPackageOverride ? packageOverride : selectedPackage
    if (targetMode !== 'referencePackages' && !targetPackage) {
      setMode(targetMode)
      setSelectedPackage(null)
      setData({ items: [], summary: { mode: targetMode }, meta: data.meta || {} })
      setPendingDelete('')
      return
    }
    setLoading(true)
    try {
      const response = await request('requestData', {
        query: buildQuery(context, targetMode, targetPackage)
      })
      setMode(targetMode)
      setPendingDelete('')
      const nextData = response.data || { items: [], summary: {}, meta: {} }
      setData(nextData)
      const summaryPackage = normalizePackageSelection(nextData.summary && nextData.summary.package)
      setSelectedPackage(targetMode === 'referencePackages' ? null : summaryPackage || targetPackage || null)
    } catch (error) {
      notify('error', error.message || t('loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  async function runAction(actionKey, targetId, input) {
    const busyKey = `${actionKey}:${targetId || 'reference'}`
    setBusy(busyKey)
    try {
      const response = await executeAction(actionKey, targetId, input, buildQuery(context, mode, selectedPackage).parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('operationDone'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.refresh !== false) {
        await loadData(mode)
      }
      return result
    } catch (error) {
      notify('error', error.message || t('actionFailed'))
      return { success: false, error }
    } finally {
      setBusy('')
      if (actionKey && actionKey.indexOf('delete_reference_') === 0) {
        setPendingDelete('')
      }
    }
  }

  async function openSourceDocument(row) {
    if (!hasReferenceSourceDocumentFileRef(row)) {
      notify('error', t('sourceDocumentUnavailable'))
      return
    }
    const busyKey = referenceSourceDocumentBusyKey(row)
    setBusy(busyKey)
    try {
      const response = await executeAction(
        'resolve_source_document_file',
        row.id,
        { sourceDocument: normalizeReferenceSourceDocumentPayload(row) },
        buildQuery(context, mode, selectedPackage).parameters
      )
      const result = response.result || {}
      if (result.success === false) {
        throw new Error(resolveText(result.message, t('sourceDocumentOpenFailed'), context))
      }
      const file = (result.data && (result.data.file || result.data)) || null
      if (!file || !(file.url || file.previewUrl)) {
        throw new Error(t('sourceDocumentOpenFailed'))
      }
      const commandResponse = await invokeClientCommand('workbench.file.open', file)
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('sourceDocumentOpenFailed'))
      }
    } catch (error) {
      notify('error', error.message || t('sourceDocumentOpenFailed'))
    } finally {
      setBusy('')
    }
  }

  async function uploadReferencePackage() {
    if (!selectedFile) {
      notify('error', t('noFile'))
      return
    }
    if (!knowledgebaseId) {
      notify('error', t('noKnowledgebase'))
      return
    }
    setBusy('upload_reference_package')
    try {
      const response = await executeFileAction(
        'upload_reference_package',
        selectedFile,
        { knowledgebaseId },
        buildQuery(context, mode, selectedPackage).parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('uploadDone'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        setSelectedFile(null)
        await loadData('referencePackages')
      }
    } catch (error) {
      notify('error', error.message || t('actionFailed'))
    } finally {
      setBusy('')
    }
  }

  function openKnowledgebaseDialog(row) {
    const options = (data.meta || {}).knowledgebaseOptions || []
    setKnowledgebaseDialog({
      row,
      knowledgebaseId: row.knowledgebaseId || knowledgebaseId || (options[0] && options[0].id) || ''
    })
  }

  function openProductProfileDialog(row) {
    const options = (data.meta || {}).productProfileOptions || []
    setProductProfileDialog({
      row,
      productProfileId: resolveBoundProductProfileId(options, row) || ((options[0] && options[0].id) || '')
    })
  }

  async function saveKnowledgebaseDialog() {
    const row = knowledgebaseDialog && knowledgebaseDialog.row
    const targetKnowledgebaseId = knowledgebaseDialog && knowledgebaseDialog.knowledgebaseId
    if (!row || !row.id || !targetKnowledgebaseId) {
      notify('error', t('noKnowledgebase'))
      return
    }
    if (targetKnowledgebaseId === row.knowledgebaseId) {
      setKnowledgebaseDialog(null)
      return
    }
    const result = await runAction('update_reference_package_knowledgebase', row.id, {
      packageId: row.id,
      knowledgebaseId: targetKnowledgebaseId
    })
    if (!result || result.success !== false) {
      setKnowledgebaseDialog(null)
    }
  }

  async function saveProductProfileDialog() {
    const row = productProfileDialog && productProfileDialog.row
    const productProfileId = productProfileDialog && productProfileDialog.productProfileId
    const options = (data.meta || {}).productProfileOptions || []
    const selectedProfile = (options || []).find((item) => item.id === productProfileId)
    if (!row || !row.id || !selectedProfile) {
      notify('error', t('noProductProfile'))
      return
    }
    if (productProfileId === resolveBoundProductProfileId(options, row)) {
      setProductProfileDialog(null)
      return
    }
    const result = await runAction('bind_reference_package_profile', row.id, {
      packageId: row.id,
      productProfileId: selectedProfile.id,
      profileKey: selectedProfile.profileKey,
      rootId: selectedProfile.rootId
    })
    if (!result || result.success !== false) {
      setProductProfileDialog(null)
    }
  }

  function openPackage(row) {
    const nextPackage = normalizePackageSelection(row)
    if (!nextPackage) return
    setSelectedPackage(nextPackage)
    void loadData('referenceDocuments', nextPackage)
  }

  function backToPackages() {
    setSelectedPackage(null)
    void loadData('referencePackages', null)
  }

  function navigateMode(nextMode) {
    if (nextMode === 'referencePackages') {
      backToPackages()
      return
    }
    if (!selectedPackage) {
      notify('info', t('choosePackageFirst'))
      return
    }
    void loadData(nextMode)
  }

  const modes = [
    ['referencePackages', t('packages')],
    ['referenceDocuments', t('documents')],
    ['referenceRequirements', t('requirements')],
    ['referenceEvidence', t('evidence')],
    ['referenceIndex', t('index')],
    ['referenceComparisons', t('comparisons')]
  ]
  const knowledgebaseOptions = (data.meta || {}).knowledgebaseOptions || []
  const productProfileOptions = (data.meta || {}).productProfileOptions || []

  return h(
    'main',
    { className: 'reference-app' },
    h(
      'header',
      { className: 'reference-head' },
      h('div', null, h('h1', null, t('title')), h('p', null, t('subtitle'))),
      h(
        'div',
        { className: 'reference-actions' },
        h(
          'select',
          {
            className: 'reference-input',
            value: knowledgebaseId,
            onChange: (event) => setKnowledgebaseId(event.target.value),
            title: t('uploadKnowledgebase'),
            'aria-label': t('uploadKnowledgebase')
          },
          knowledgebaseOptions.length
            ? knowledgebaseOptions.map((item) =>
                h('option', { key: item.id, value: item.id }, item.label || item.name || item.id)
              )
            : h('option', { value: '' }, t('noKnowledgebase'))
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button',
            onClick: () => loadData(mode),
            disabled: loading
          },
          t('refresh')
        ),
        h(
          'label',
          { className: 'reference-button reference-file-button' },
          t('chooseFile'),
          h('input', {
            type: 'file',
            accept: '.zip,.rar,.7z,.tar,.tar.gz,.tgz,.gz,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.txt',
            onChange: (event) => setSelectedFile((event.target.files && event.target.files[0]) || null)
          })
        ),
        h(
          'span',
          { className: 'reference-file-name' },
          selectedFile ? t('selectedFile', { name: selectedFile.name }) : t('noFile')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button primary',
            onClick: uploadReferencePackage,
            disabled: !selectedFile || !knowledgebaseId || Boolean(busy)
          },
          busy === 'upload_reference_package' ? t('uploading') : t('uploadPackage')
        )
      )
    ),
    h(
      'nav',
      { className: 'reference-tabs' },
      modes.map(([key, label]) =>
        h(
          'button',
          {
            key,
            type: 'button',
            className: key === mode ? 'reference-tab active' : 'reference-tab',
            onClick: () => navigateMode(key),
            disabled: loading || (key !== 'referencePackages' && !selectedPackage),
            title: key !== 'referencePackages' && !selectedPackage ? t('choosePackageFirst') : undefined
          },
          label
        )
      )
    ),
    selectedPackage
      ? h(SelectedPackageBar, {
          selectedPackage,
          knowledgebaseOptions,
          t,
          backToPackages
        })
      : null,
    loading ? h('div', { className: 'reference-notice' }, t('loading')) : null,
    h(ReferenceTable, {
      items: data.items || [],
      mode,
      t,
      busy,
      selectedPackage,
      pendingDelete,
      setPendingDelete,
      knowledgebaseOptions,
      productProfileOptions,
      openSourceDocument,
      openKnowledgebaseDialog,
      openProductProfileDialog,
      openPackage,
      runAction
    }),
    h(KnowledgebaseDialog, {
      dialog: knowledgebaseDialog,
      options: knowledgebaseOptions,
      t,
      busy,
      setDialog: setKnowledgebaseDialog,
      onSave: saveKnowledgebaseDialog
    }),
    h(ProductProfileDialog, {
      dialog: productProfileDialog,
      options: productProfileOptions,
      t,
      busy,
      setDialog: setProductProfileDialog,
      onSave: saveProductProfileDialog
    })
  )
}

function ReferenceTable(props) {
  const columns = getColumns(props.mode, props.t)
  if (props.mode !== 'referencePackages' && !props.selectedPackage) {
    return h(
      'section',
      { className: 'reference-panel' },
      h('div', { className: 'reference-empty' }, props.t('choosePackageFirst'))
    )
  }
  return h(
    'section',
    { className: 'reference-panel' },
    props.items.length
      ? h(
          'div',
          { className: 'reference-table-wrap' },
          h(
            'table',
            { className: 'reference-table' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                columns.map((column) => h('th', { key: column }, column))
              )
            ),
            h(
              'tbody',
              null,
              props.items.map((row, index) => renderRow(props, row, index))
            )
          )
        )
      : h('div', { className: 'reference-empty' }, props.t('empty'))
  )
}

function SelectedPackageBar(props) {
  const selectedPackage = props.selectedPackage || {}
  return h(
    'section',
    { className: 'reference-package-context' },
    h(
      'div',
      { className: 'reference-package-main' },
      h('span', { className: 'reference-package-label' }, props.t('currentPackage')),
      h(
        'strong',
        null,
        [
          selectedPackage.packageCode || selectedPackage.id,
          selectedPackage.version ? `/ ${selectedPackage.version}` : '',
          selectedPackage.name ? `/ ${selectedPackage.name}` : ''
        ]
          .filter(Boolean)
          .join(' ')
      ),
      h(
        'span',
        { className: 'reference-package-kb' },
        knowledgebaseLabel(props.knowledgebaseOptions, selectedPackage.knowledgebaseId, props.t)
      )
    ),
    h(
      'button',
      {
        type: 'button',
        className: 'reference-button small',
        onClick: props.backToPackages
      },
      props.t('backToPackages')
    )
  )
}

function getColumns(mode, t) {
  if (mode === 'referenceDocuments')
    return [t('fileName'), t('role'), t('pages'), t('parseStatus'), t('updatedAt'), t('actions')]
  if (mode === 'referenceRequirements')
    return [t('requirementKey'), t('category'), t('status'), t('content'), t('evidence'), t('actions')]
  if (mode === 'referenceEvidence')
    return [t('sourceDocument'), t('page'), t('evidenceText'), t('confidence'), t('updatedAt')]
  if (mode === 'referenceIndex')
    return [
      t('packageCode'),
      t('version'),
      t('indexStatus'),
      t('knowledgebase'),
      t('indexedAt'),
      t('confirmedRequirementCount'),
      t('actions')
    ]
  if (mode === 'referenceComparisons')
    return [t('contractNo'), t('lineNo'), t('requirementKey'), t('status'), t('rationale'), t('updatedAt')]
  return [
    t('packageCode'),
    t('version'),
    t('status'),
    t('active'),
    t('knowledgebase'),
    t('sourceDocumentCount'),
    t('requirementCount'),
    t('confirmedRequirementCount'),
    t('actions')
  ]
}

function renderRow(props, row, index) {
  const t = props.t
  const key = row.id || `${props.mode}:${index}`
  if (props.mode === 'referenceDocuments') {
    return h(
      'tr',
      { key },
      h('td', null, value(row.fileName)),
      h('td', null, labelValue(t, 'role', row.role)),
      h('td', null, value(row.pages)),
      h('td', null, parseStatusCell(t, row)),
      h('td', null, formatDate(row.updatedAt)),
      h(
        'td',
        null,
        h(
          'div',
          { className: 'row-actions' },
          previewButton(props, row),
          reparseButton(props, row),
          deleteButton(
            props,
            row,
            'delete_reference_source_document',
            { sourceDocumentId: row.id },
            'confirmDeleteDocument'
          )
        )
      )
    )
  }
  if (props.mode === 'referenceRequirements') {
    return h(
      'tr',
      { key },
      h('td', { className: 'code' }, value(row.requirementKey)),
      h('td', null, value(row.category)),
      h('td', null, badge(t, row.status)),
      h('td', null, short(row.content || row.title)),
      h('td', null, Array.isArray(row.evidence) ? row.evidence.length : 0),
      h(
        'td',
        null,
        h(
          'div',
          { className: 'row-actions' },
          h(
            'button',
            {
              className: 'reference-button small',
              onClick: () => props.runAction('review_reference_requirement', row.id, { status: 'confirmed' }),
              disabled: props.busy === `review_reference_requirement:${row.id}`
            },
            t('confirm')
          ),
          h(
            'button',
            {
              className: 'reference-button small danger',
              onClick: () => props.runAction('review_reference_requirement', row.id, { status: 'discarded' }),
              disabled: props.busy === `review_reference_requirement:${row.id}`
            },
            t('discard')
          ),
          deleteButton(
            props,
            row,
            'delete_reference_requirement',
            { requirementId: row.id },
            'confirmDeleteRequirement'
          )
        )
      )
    )
  }
  if (props.mode === 'referenceEvidence') {
    return h(
      'tr',
      { key },
      h('td', null, value(row.sourceDocumentName)),
      h('td', null, value(row.page)),
      h('td', null, short(row.evidenceText)),
      h('td', null, formatConfidence(row.confidence)),
      h('td', null, formatDate(row.updatedAt))
    )
  }
  if (props.mode === 'referenceIndex') {
    return h(
      'tr',
      { key },
      h('td', { className: 'code' }, value(row.packageCode)),
      h('td', null, value(row.version)),
      h('td', null, badge(t, row.indexStatus)),
      h('td', null, knowledgebaseCell(props, row.knowledgebaseId)),
      h('td', null, formatDate(row.indexedAt)),
      h('td', null, row.confirmedRequirementCount || 0),
      h('td', null, reindexButton(props, row))
    )
  }
  if (props.mode === 'referenceComparisons') {
    return h(
      'tr',
      { key },
      h('td', { className: 'code' }, value(row.contractNo)),
      h('td', null, value(row.lineNo)),
      h('td', { className: 'code' }, value(row.requirementKey)),
      h('td', null, badge(t, row.status)),
      h('td', null, short(row.rationale)),
      h('td', null, formatDate(row.updatedAt))
    )
  }
  return h(
    'tr',
    { key },
    h('td', { className: 'code' }, packageLink(props, row)),
    h('td', null, value(row.version)),
    h('td', null, badge(t, row.status)),
    h('td', null, row.active ? t('yes') : t('no')),
    h('td', null, knowledgebaseCell(props, row.knowledgebaseId)),
    h('td', null, row.sourceDocumentCount || 0),
    h('td', null, row.requirementCount || 0),
    h('td', null, row.confirmedRequirementCount || 0),
    h(
      'td',
      null,
      h(
        'div',
        { className: 'row-actions' },
        openPackageButton(props, row),
        h(
          'button',
          {
            className: 'reference-button small',
            onClick: () =>
              props.runAction('finalize_reference_package', row.id, {
                packageId: row.id,
                status: 'active',
                active: true
              }),
            disabled: !row.id || row.active || props.busy === `finalize_reference_package:${row.id}`
          },
          t('activate')
        ),
        knowledgebaseButton(props, row),
        productProfileButton(props, row),
        reindexButton(props, row),
        deleteButton(props, row, 'delete_reference_package', { packageId: row.id }, 'confirmDeletePackage')
      )
    )
  )
}

function reparseButton(props, row) {
  const busyKey = `reprocess_reference_source_document:${row.id}`
  return h(
    'button',
    {
      className: 'reference-button small',
      onClick: () => props.runAction('reprocess_reference_source_document', row.id, { sourceDocumentId: row.id }),
      disabled: !row.id || Boolean(props.busy) || props.busy === busyKey
    },
    props.t('reparse')
  )
}

function previewButton(props, row) {
  const busyKey = referenceSourceDocumentBusyKey(row)
  const disabled = !hasReferenceSourceDocumentFileRef(row) || Boolean(props.busy)
  return h(
    'button',
    {
      className: 'reference-button small',
      title: disabled && !hasReferenceSourceDocumentFileRef(row) ? props.t('sourceDocumentUnavailable') : undefined,
      onClick: () => props.openSourceDocument(row),
      disabled
    },
    props.busy === busyKey ? props.t('openingPreview') : props.t('preview')
  )
}

function deleteButton(props, row, actionKey, input, confirmKey) {
  const pendingKey = `${actionKey}:${row.id}`
  const pending = props.pendingDelete === pendingKey
  if (pending) {
    return h(
      React.Fragment,
      null,
      h(
        'button',
        {
          className: 'reference-button small danger',
          title: props.t(confirmKey),
          onClick: () => props.runAction(actionKey, row.id, input),
          disabled: !row.id || props.busy === pendingKey
        },
        props.t('confirmDelete')
      ),
      h(
        'button',
        {
          className: 'reference-button small',
          onClick: () => props.setPendingDelete(''),
          disabled: props.busy === pendingKey
        },
        props.t('cancel')
      )
    )
  }
  return h(
    'button',
    {
      className: 'reference-button small danger',
      title: props.t(confirmKey),
      onClick: () => props.setPendingDelete(pendingKey),
      disabled: !row.id || Boolean(props.busy)
    },
    props.t('delete')
  )
}

function reindexButton(props, row) {
  const packageKnowledgebaseId = row.knowledgebaseId || ''
  return h(
    'button',
    {
      className: 'reference-button small',
      onClick: () =>
        props.runAction('reindex_reference_package_to_knowledgebase', row.id, {
          packageId: row.id,
          knowledgebaseId: packageKnowledgebaseId
        }),
      disabled:
        !row.id ||
        !packageKnowledgebaseId ||
        props.busy === `reindex_reference_package_to_knowledgebase:${row.id}`,
      title: packageKnowledgebaseId ? undefined : props.t('packageKnowledgebaseRequired')
    },
    props.t('reindex')
  )
}

function knowledgebaseButton(props, row) {
  return h(
    'button',
    {
      className: 'reference-button small',
      onClick: () => props.openKnowledgebaseDialog(row),
      disabled: !row.id || Boolean(props.busy)
    },
    props.t('configureKnowledgebase')
  )
}

function productProfileButton(props, row) {
  return h(
    'button',
    {
      className: 'reference-button small',
      onClick: () => props.openProductProfileDialog(row),
      disabled: !row.id || Boolean(props.busy)
    },
    props.t('bindProductProfile')
  )
}

function openPackageButton(props, row) {
  return h(
    'button',
    {
      className: 'reference-button small',
      onClick: () => props.openPackage(row),
      disabled: !row.id || Boolean(props.busy)
    },
    props.t('openPackage')
  )
}

function packageLink(props, row) {
  return h(
    'button',
    {
      type: 'button',
      className: 'reference-link code',
      onClick: () => props.openPackage(row),
      disabled: !row.id || Boolean(props.busy),
      title: props.t('openPackage')
    },
    value(row.packageCode)
  )
}

function knowledgebaseCell(props, knowledgebaseId) {
  return h(
    'span',
    { className: 'reference-kb-value' },
    knowledgebaseLabel(props.knowledgebaseOptions, knowledgebaseId, props.t)
  )
}

function knowledgebaseLabel(options, knowledgebaseId, t) {
  const id = String(knowledgebaseId || '').trim()
  if (!id) return t('notConfigured')
  const option = (options || []).find((item) => item.id === id)
  return (option && (option.label || option.name || option.id)) || id
}

function productProfileLabel(options, row, t) {
  const profileId = resolveBoundProductProfileId(options, row)
  if (profileId) {
    const option = (options || []).find((item) => item.id === profileId)
    if (option) {
      return option.label || option.title || option.profileKey || option.rootId || option.id
    }
  }
  return row && (row.boundProductProfileKey || row.boundProductProfileRootId || row.boundProductProfileId)
    ? row.boundProductProfileKey || row.boundProductProfileRootId || row.boundProductProfileId
    : t('productProfileNotBound')
}

function resolveBoundProductProfileId(options, row) {
  if (!row) return ''
  const boundId = row.boundProductProfileId || ''
  if (boundId && (options || []).some((item) => item.id === boundId)) {
    return boundId
  }
  const boundKey = row.boundProductProfileKey || ''
  const boundRootId = row.boundProductProfileRootId || ''
  const option = (options || []).find(
    (item) => (boundKey && item.profileKey === boundKey) || (boundRootId && item.rootId === boundRootId)
  )
  return option ? option.id : ''
}

function KnowledgebaseDialog(props) {
  const dialog = props.dialog
  if (!dialog) return null
  const row = dialog.row || {}
  const currentKnowledgebaseId = row.knowledgebaseId || ''
  const selectedKnowledgebaseId = dialog.knowledgebaseId || ''
  const busyKey = `update_reference_package_knowledgebase:${row.id}`
  const unchanged = selectedKnowledgebaseId === currentKnowledgebaseId
  const disabled = !selectedKnowledgebaseId || unchanged || props.busy === busyKey
  return h(
    'div',
    { className: 'reference-dialog-backdrop' },
    h(
      'section',
      {
        className: 'reference-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.t('changeKnowledgebaseTitle')
      },
      h(
        'header',
        { className: 'reference-dialog-head' },
        h(
          'div',
          null,
          h('h2', null, props.t('changeKnowledgebaseTitle')),
          h('p', null, props.t('changeKnowledgebaseDescription'))
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button small',
            onClick: () => props.setDialog(null),
            disabled: props.busy === busyKey
          },
          props.t('cancel')
        )
      ),
      h(
        'div',
        { className: 'reference-dialog-body' },
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('packageCode')),
          h('strong', null, value(row.packageCode))
        ),
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('version')),
          h('strong', null, value(row.version))
        ),
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('currentKnowledgebase')),
          h('strong', null, knowledgebaseLabel(props.options, currentKnowledgebaseId, props.t))
        ),
        h(
          'label',
          { className: 'reference-field' },
          h('span', null, props.t('newKnowledgebase')),
          h(
            'select',
            {
              className: 'reference-input',
              value: selectedKnowledgebaseId,
              onChange: (event) =>
                props.setDialog({
                  ...dialog,
                  knowledgebaseId: event.target.value
                })
            },
            h('option', { value: '' }, props.t('notConfigured')),
            (props.options || []).map((item) =>
              h('option', { key: item.id, value: item.id }, item.label || item.name || item.id)
            )
          )
        ),
        h('p', { className: 'reference-warning-text' }, props.t('knowledgebaseChangeWarning'))
      ),
      h(
        'footer',
        { className: 'reference-dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button',
            onClick: () => props.setDialog(null),
            disabled: props.busy === busyKey
          },
          props.t('cancel')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button primary',
            onClick: props.onSave,
            disabled
          },
          props.busy === busyKey ? props.t('changingKnowledgebase') : props.t('confirmChangeKnowledgebase')
        )
      )
    )
  )
}

function ProductProfileDialog(props) {
  const dialog = props.dialog
  if (!dialog) return null
  const row = dialog.row || {}
  const selectedProductProfileId = dialog.productProfileId || ''
  const currentProductProfileId = resolveBoundProductProfileId(props.options, row)
  const busyKey = `bind_reference_package_profile:${row.id}`
  const unchanged = selectedProductProfileId === currentProductProfileId
  const disabled = !selectedProductProfileId || unchanged || props.busy === busyKey
  return h(
    'div',
    { className: 'reference-dialog-backdrop' },
    h(
      'section',
      {
        className: 'reference-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': props.t('changeProductProfileTitle')
      },
      h(
        'header',
        { className: 'reference-dialog-head' },
        h(
          'div',
          null,
          h('h2', null, props.t('changeProductProfileTitle')),
          h('p', null, props.t('changeProductProfileDescription'))
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button small',
            onClick: () => props.setDialog(null),
            disabled: props.busy === busyKey
          },
          props.t('cancel')
        )
      ),
      h(
        'div',
        { className: 'reference-dialog-body' },
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('packageCode')),
          h('strong', null, value(row.packageCode))
        ),
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('version')),
          h('strong', null, value(row.version))
        ),
        h(
          'div',
          { className: 'reference-dialog-row' },
          h('span', null, props.t('currentProductProfile')),
          h('strong', null, productProfileLabel(props.options, row, props.t))
        ),
        h(
          'label',
          { className: 'reference-field' },
          h('span', null, props.t('newProductProfile')),
          h(
            'select',
            {
              className: 'reference-input',
              value: selectedProductProfileId,
              onChange: (event) =>
                props.setDialog({
                  ...dialog,
                  productProfileId: event.target.value
                })
            },
            h('option', { value: '' }, (props.options || []).length ? props.t('selectProductProfile') : props.t('noProductProfile')),
            (props.options || []).map((item) =>
              h('option', { key: item.id, value: item.id }, item.label || item.title || item.id)
            )
          )
        ),
        h('p', { className: 'reference-warning-text' }, props.t('productProfileBindingWarning'))
      ),
      h(
        'footer',
        { className: 'reference-dialog-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button',
            onClick: () => props.setDialog(null),
            disabled: props.busy === busyKey
          },
          props.t('cancel')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'reference-button primary',
            onClick: props.onSave,
            disabled
          },
          props.busy === busyKey ? props.t('bindingProductProfile') : props.t('confirmBindProductProfile')
        )
      )
    )
  )
}

function referenceSourceDocumentBusyKey(row) {
  return `resolve_source_document_file:${(row && (row.id || row.knowledgeDocumentId || row.fileName)) || 'document'}`
}

function hasReferenceSourceDocumentFileRef(row) {
  if (!row) return false
  const relativePath = row.relativePath || ''
  return Boolean(
    row.fileId ||
    row.fileAssetId ||
    row.storageFileId ||
    row.knowledgeDocumentId ||
    row.url ||
    row.fileUrl ||
    row.previewUrl ||
    /^https?:\/\//i.test(relativePath)
  )
}

function normalizeReferenceSourceDocumentPayload(row) {
  return compactObject({
    role: row.role,
    name: row.fileName || row.name,
    fileName: row.fileName,
    relativePath: row.relativePath,
    hash: row.hash,
    pages: row.pages,
    textDigest: row.textDigest,
    fileId: row.fileId,
    fileAssetId: row.fileAssetId,
    storageFileId: row.storageFileId,
    knowledgeDocumentId: row.knowledgeDocumentId,
    knowledgebaseId: row.knowledgebaseId,
    url: row.url,
    fileUrl: row.fileUrl,
    previewUrl: row.previewUrl,
    mimeType: row.mimeType,
    size: row.size
  })
}

function compactObject(record) {
  const result = {}
  Object.keys(record || {}).forEach((key) => {
    const value = record[key]
    if (value !== undefined && value !== null && value !== '') {
      result[key] = value
    }
  })
  return result
}

function normalizePackageSelection(input) {
  if (!input) return null
  const id = input.id || input.packageId
  const packageCode = input.packageCode
  if (!id && !packageCode) return null
  return compactObject({
    id,
    packageId: id,
    packageCode,
    version: input.version || input.packageVersion,
    name: input.name,
    customerName: input.customerName,
    projectNo: input.projectNo,
    projectName: input.projectName,
    status: input.status,
    active: input.active,
    knowledgebaseId: input.knowledgebaseId
  })
}

function parseStatusCell(t, row) {
  const details = []
  const progress = normalizeProgress(row.kbProgress)
  if (progress !== null && row.parseStatus === 'processing') {
    details.push(`${progress}%`)
  }
  if (row.kbProcessMsg) {
    details.push(row.kbProcessMsg)
  }
  return h(
    'div',
    { className: 'reference-parse-status', title: details.join(' · ') || undefined },
    badge(t, row.parseStatus, 'parseStatus'),
    details.length ? h('span', { className: 'reference-parse-detail' }, details[0]) : null
  )
}

function normalizeProgress(input) {
  const value = typeof input === 'number' ? input : Number(input)
  if (!Number.isFinite(value)) return null
  return Math.max(0, Math.min(100, Math.round(value)))
}

function isReferenceDocumentProcessing(row) {
  if (!row || !row.knowledgeDocumentId) return false
  return row.parseStatus === 'pending' || row.parseStatus === 'processing'
}

function badge(t, text, namespace?) {
  return h(
    'span',
    { className: `reference-badge ${String(text || '').toLowerCase()}` },
    labelValue(t, namespace || 'status', text)
  )
}

function labelValue(t, namespace, input) {
  const raw = value(input)
  if (raw === '-') return raw
  const key = `${namespace}_${String(input)}`
  const translated = t(key)
  return translated === key ? raw : translated
}

function value(input) {
  if (input === undefined || input === null || input === '') return '-'
  return String(input)
}

function short(input) {
  const text = value(input)
  return text.length > 140 ? `${text.slice(0, 137)}...` : text
}

function formatConfidence(input) {
  return typeof input === 'number' ? input.toFixed(2) : '-'
}

function formatDate(input) {
  if (!input) return '-'
  const date = new Date(input)
  return Number.isNaN(date.getTime()) ? String(input) : date.toLocaleString()
}

function resolveText(input, fallback, context) {
  if (typeof input === 'string') return input
  if (!isObject(input)) return fallback
  const locale = normalizeLocale(context && context.locale)
  return input[locale] || input.zh_Hans || input.en_US || input['en-US'] || fallback
}

function injectStyles() {
  const style = document.createElement('style')
  style.textContent = `
:root {
color-scheme: light dark;
--reference-bg: var(--xui-color-background, #f8fafc);
--reference-panel: var(--xui-color-card, #ffffff);
--reference-text: var(--xui-color-foreground, #0f172a);
--reference-muted: var(--xui-color-muted-foreground, #64748b);
--reference-border: var(--xui-color-border, #e2e8f0);
--reference-primary: var(--xui-color-primary);
--reference-primary-hover: var(--xui-color-primary-hover, color-mix(in srgb, var(--xui-color-primary) 88%, var(--xui-color-foreground)));
--reference-primary-foreground: var(--xui-color-primary-foreground);
--reference-primary-soft: color-mix(in srgb, var(--reference-primary) 12%, var(--reference-panel));
--reference-primary-border: color-mix(in srgb, var(--reference-primary) 32%, var(--reference-border));
--reference-danger: var(--xui-color-destructive, #dc2626);
--reference-success: var(--xui-color-success, #047857);
--reference-success-soft: color-mix(in srgb, var(--reference-success) 12%, var(--reference-panel));
--reference-success-border: color-mix(in srgb, var(--reference-success) 32%, var(--reference-border));
--reference-warning: var(--xui-color-warning, #92400e);
--reference-warning-soft: color-mix(in srgb, var(--reference-warning) 12%, var(--reference-panel));
--reference-warning-border: color-mix(in srgb, var(--reference-warning) 32%, var(--reference-border));
--reference-danger-soft: color-mix(in srgb, var(--reference-danger) 12%, var(--reference-panel));
--reference-danger-border: color-mix(in srgb, var(--reference-danger) 32%, var(--reference-border));
--reference-muted-soft: color-mix(in srgb, var(--reference-muted) 12%, var(--reference-panel));
--reference-muted-border: color-mix(in srgb, var(--reference-muted) 32%, var(--reference-border));
}
@media (prefers-color-scheme: dark) {
:root {
  --reference-bg: var(--xui-color-background, #0b0f19);
  --reference-panel: var(--xui-color-card, #111827);
  --reference-text: var(--xui-color-foreground, #f8fafc);
  --reference-muted: var(--xui-color-muted-foreground, #94a3b8);
  --reference-border: var(--xui-color-border, rgba(148, 163, 184, 0.24));
  --reference-danger: var(--xui-color-destructive, #f87171);
}
}
html[data-theme="dark"], body[data-theme="dark"], html.dark, body.dark {
--reference-bg: var(--xui-color-background, #0b0f19);
--reference-panel: var(--xui-color-card, #111827);
--reference-text: var(--xui-color-foreground, #f8fafc);
--reference-muted: var(--xui-color-muted-foreground, #94a3b8);
--reference-border: var(--xui-color-border, rgba(148, 163, 184, 0.24));
--reference-danger: var(--xui-color-destructive, #f87171);
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--reference-bg); color: var(--reference-text); font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
.reference-app { min-height: 100vh; padding: 18px; display: grid; gap: 14px; align-content: start; }
.reference-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.reference-head h1 { margin: 0; font-size: 22px; line-height: 1.2; }
.reference-head p { margin: 6px 0 0; color: var(--reference-muted); line-height: 1.5; }
.reference-actions, .row-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.reference-tabs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.reference-package-context { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid var(--reference-border); border-radius: 8px; background: var(--reference-panel); padding: 10px 12px; }
.reference-package-main { min-width: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.reference-package-label { color: var(--reference-muted); font-size: 12px; font-weight: 700; }
.reference-package-main strong { min-width: 0; overflow-wrap: anywhere; }
.reference-package-kb { display: inline-flex; align-items: center; min-height: 22px; border: 1px solid var(--reference-primary-border); border-radius: 999px; padding: 0 8px; color: var(--reference-primary); background: var(--reference-primary-soft); font-size: 12px; font-weight: 700; }
.reference-tab, .reference-button, .reference-input { height: 34px; border: 1px solid var(--reference-border); border-radius: 6px; background: var(--reference-panel); color: var(--reference-text); font: inherit; }
.reference-tab, .reference-button { padding: 0 12px; cursor: pointer; font-weight: 700; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease; }
.reference-button.small { height: 28px; padding: 0 8px; font-size: 12px; }
.reference-tab:hover:not(:disabled), .reference-button:hover:not(:disabled) { background: var(--reference-muted-soft); border-color: var(--reference-muted-border); box-shadow: 0 1px 0 color-mix(in srgb, var(--reference-border) 55%, transparent); }
.reference-button.primary { color: var(--reference-primary-foreground); background: var(--reference-primary); border-color: var(--reference-primary); }
.reference-button.primary:hover:not(:disabled) { background: var(--reference-primary-hover); border-color: var(--reference-primary-hover); box-shadow: 0 1px 0 var(--reference-primary-border); }
.reference-button.danger { color: var(--reference-danger); }
.reference-button.danger:hover:not(:disabled) { color: var(--reference-danger); background: var(--reference-danger-soft); border-color: var(--reference-danger-border); }
.reference-button:disabled, .reference-tab:disabled { opacity: 0.55; cursor: not-allowed; }
.reference-file-button { position: relative; display: inline-flex; align-items: center; overflow: hidden; }
.reference-file-button input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.reference-file-name { max-width: 260px; color: var(--reference-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reference-tab.active { color: var(--reference-primary-foreground); background: var(--reference-primary); border-color: var(--reference-primary); }
.reference-tab.active:hover:not(:disabled) { background: var(--reference-primary-hover); border-color: var(--reference-primary-hover); box-shadow: 0 1px 0 var(--reference-primary-border); }
.reference-input { min-width: 220px; padding: 0 10px; }
.reference-link { appearance: none; border: 0; border-radius: 4px; background: transparent; color: var(--reference-primary); cursor: pointer; display: inline; padding: 0; text-align: left; text-decoration: underline; text-underline-offset: 3px; }
.reference-link:hover:not(:disabled) { color: var(--reference-primary-hover); background: var(--reference-primary-soft); box-shadow: 0 0 0 3px var(--reference-primary-soft); }
.reference-link:disabled { cursor: not-allowed; opacity: 0.55; }
.reference-notice, .reference-empty { border: 1px solid var(--reference-border); border-radius: 8px; background: var(--reference-panel); padding: 16px; color: var(--reference-muted); }
.reference-panel { min-width: 0; }
.reference-table-wrap { border: 1px solid var(--reference-border); border-radius: 8px; background: var(--reference-panel); overflow: auto; }
.reference-table { width: 100%; min-width: 1280px; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
.reference-table th, .reference-table td { border-bottom: 1px solid var(--reference-border); padding: 10px 12px; text-align: left; vertical-align: top; line-height: 1.45; overflow-wrap: anywhere; }
.reference-table th { position: sticky; top: 0; background: var(--reference-panel); color: var(--reference-muted); font-size: 12px; text-transform: uppercase; z-index: 1; }
.reference-table tr:last-child td { border-bottom: 0; }
.reference-table th:last-child, .reference-table td:last-child { width: 440px; min-width: 440px; }
.reference-table td:last-child { overflow-wrap: normal; }
.reference-table .row-actions { flex-wrap: nowrap; white-space: nowrap; }
.code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace; font-size: 12px; }
.reference-parse-status { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-width: 0; }
.reference-parse-detail { max-width: 160px; color: var(--reference-muted); font-size: 11px; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.reference-kb-value { display: inline-block; max-width: 220px; overflow: hidden; text-overflow: ellipsis; vertical-align: top; white-space: nowrap; }
.reference-badge { display: inline-flex; align-items: center; min-height: 22px; border: 1px solid var(--reference-border); border-radius: 999px; padding: 0 8px; font-size: 12px; font-weight: 700; }
.reference-badge.active, .reference-badge.confirmed, .reference-badge.indexed, .reference-badge.satisfied, .reference-badge.parsed { color: var(--reference-success); background: var(--reference-success-soft); border-color: var(--reference-success-border); }
.reference-badge.failed, .reference-badge.discarded, .reference-badge.conflict, .reference-badge.missing { color: var(--reference-danger); background: var(--reference-danger-soft); border-color: var(--reference-danger-border); }
.reference-badge.processing { color: var(--reference-primary); background: var(--reference-primary-soft); border-color: var(--reference-primary-border); }
.reference-badge.pending { color: var(--reference-warning); background: var(--reference-warning-soft); border-color: var(--reference-warning-border); }
.reference-badge.cancelled, .reference-badge.not_linked { color: var(--reference-muted); background: var(--reference-muted-soft); border-color: var(--reference-muted-border); }
.reference-dialog-backdrop { position: fixed; inset: 0; z-index: 40; display: grid; place-items: center; padding: 18px; background: color-mix(in srgb, var(--reference-bg) 72%, transparent); }
.reference-dialog { width: min(560px, 100%); max-height: min(680px, calc(100vh - 36px)); display: flex; flex-direction: column; border: 1px solid var(--reference-border); border-radius: 8px; background: var(--reference-panel); color: var(--reference-text); box-shadow: 0 20px 60px rgba(15, 23, 42, 0.24); overflow: hidden; }
.reference-dialog-head, .reference-dialog-actions { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px; border-bottom: 1px solid var(--reference-border); }
.reference-dialog-actions { justify-content: flex-end; border-top: 1px solid var(--reference-border); border-bottom: 0; }
.reference-dialog-head h2 { margin: 0; font-size: 18px; line-height: 1.3; }
.reference-dialog-head p { margin: 4px 0 0; color: var(--reference-muted); line-height: 1.45; }
.reference-dialog-body { display: grid; gap: 12px; padding: 16px; overflow: auto; }
.reference-dialog-row { display: grid; grid-template-columns: 140px minmax(0, 1fr); gap: 10px; align-items: start; }
.reference-dialog-row span, .reference-field > span { color: var(--reference-muted); }
.reference-dialog-row strong { min-width: 0; overflow-wrap: anywhere; }
.reference-field { display: grid; gap: 6px; }
.reference-field .reference-input { width: 100%; min-width: 0; }
.reference-warning-text { margin: 0; border: 1px solid var(--reference-warning-border); border-radius: 6px; padding: 10px 12px; color: var(--reference-warning); background: var(--reference-warning-soft); line-height: 1.5; }
@media (max-width: 760px) {
.reference-app { padding: 12px; }
.reference-head { flex-direction: column; }
.reference-actions { width: 100%; }
.reference-package-context { align-items: stretch; flex-direction: column; }
.reference-input { width: 100%; min-width: 0; }
.reference-file-name { max-width: 100%; }
.reference-dialog-row { grid-template-columns: 1fr; gap: 4px; }
}
`
  document.head.appendChild(style)
}

injectStyles()
ReactDOM.createRoot(document.getElementById('root')).render(h(ReferenceLibraryApp))
post('ready')

export {}

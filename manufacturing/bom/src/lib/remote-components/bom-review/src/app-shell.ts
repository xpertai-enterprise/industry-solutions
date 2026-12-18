import { React, h } from './vendor'
import { bomArtifactName } from '../../../artifact-names'
import { DEFAULT_REVIEW_ACTIVE_TAB } from './preamble'
import { request, reportResize, executeAction, executeFileAction, invokeClientCommand, withTimeout, notify, createTranslator, buildQuery, getViewVariant, isVisibleTab, getDefaultActiveTab, writeStoredActiveTab, activeTabFromViewMode, readStoredActiveTab, usesKnowledgebaseRecall, getTabSpecs, isObject } from './runtime'
import { EmptyState, ContractDataView } from './views/contracts'
import { AgentReviewDrawer, CandidateDetailDrawer, MatchView } from './views/matches'
import { ProductProfileManualDialog, ProductProfilePreviewDialog, ProductProfileView } from './views/maintenance-profiles'
import { MaterialMasterView } from './views/material-master'
import { TechnicalNoticeView } from './views/technical-notices'
import { AnalysisView, ReviewView } from './views/legacy-review'
import { ProcessFlowView } from './views/process-flow'
import * as fmt from './common/formatters'
const { field, statCard, operationTag, reviewStatus, matchReviewStatus, contractStatus, technicalDifferenceChipClass, decisionTag, formatRetrievalProvider, formatRetrievalMode, formatTraceRetrievalMode, formatProviderRetrievalMode, formatTraceValue, formatTraceProviderFilters, traceMergeMatchesCandidate, differenceStatusClass, differenceStatusTag, bomDifferenceLocation, materialRowDifferenceClass, productTitle, productSubTitle, recommendedBom, differenceSummary, joinLimited, agentReviewStatusLabel, agentReviewStatusTag, aiProfileStatusLabel, aiProfileStatusTag, productProfileStatusLabel, productProfileStatusTag, agentReviewDecisionLabel, agentReviewCandidateLabel, summarizeInline, agentReviewCompact, candidateList, confidenceBar, scoreFormulaCell, formulaPanel, formulaTermDetails, formatFormulaNumber, highlightText, formatConfidence, resolveText, buildDrafts, flattenMaterialTree, cleanMaterialDetail, attachTechnicalDataToProductRows, groupTechnicalRowsByLine, normalizeLineNo, collectProductTechnicalAttributes, collectProductTechnicalDifferences, valueOrDash, clippedText, expandableText, formatProtocolFeatures, formatSourceDocumentLabel, hasSourceDocumentFileRef, sourceDocumentBusyKey, normalizeSourceDocumentPayload, compactObject, formatDateTime, escapeRegExp } = fmt

export function BomReviewApp() {
  const [context, setContext] = React.useState(null)
  const [query, setQuery] = React.useState({ page: 1, pageSize: 50, parameters: {} })
  const [data, setData] = React.useState({ items: [], summary: {} })
  // The legacy review page is kept below, but its tab is hidden from the current navigation.
  const [activeTab, setActiveTabState] = React.useState(DEFAULT_REVIEW_ACTIVE_TAB)
  const [mode, setMode] = React.useState('analysis')
  const [maintenanceData, setMaintenanceData] = React.useState({ items: [], meta: {} })
  const [materialMasterData, setMaterialMasterData] = React.useState({ items: [], summary: {}, meta: {} })
  const [technicalNoticeData, setTechnicalNoticeData] = React.useState({ items: [], summary: {}, meta: {} })
  const [technicalNoticeTabs, setTechnicalNoticeTabs] = React.useState([])
  const [activeTechnicalNoticeId, setActiveTechnicalNoticeId] = React.useState('')
  const [technicalNoticeTabData, setTechnicalNoticeTabData] = React.useState({})
  const [technicalNoticeMatchDrafts, setTechnicalNoticeMatchDrafts] = React.useState({})
  const [technicalNoticeMatchDetail, setTechnicalNoticeMatchDetail] = React.useState(null)
  const [technicalNoticeMatchDetailBusy, setTechnicalNoticeMatchDetailBusy] = React.useState(false)
  const [processData, setProcessData] = React.useState({ items: [], summary: {}, meta: {} })
  const [contractData, setContractData] = React.useState({ items: [], summary: {} })
  const [matchData, setMatchData] = React.useState({ items: [], summary: {} })
  const [contractSearch, setContractSearch] = React.useState('')
  const [selectedContractId, setSelectedContractId] = React.useState('')
  const [selectedFile, setSelectedFile] = React.useState(null)
  const [preview, setPreview] = React.useState(null)
  const [loading, setLoading] = React.useState(false)
  const [maintenanceLoading, setMaintenanceLoading] = React.useState(false)
  const [materialMasterLoading, setMaterialMasterLoading] = React.useState(false)
  const [technicalNoticeLoading, setTechnicalNoticeLoading] = React.useState(false)
  const [processLoading, setProcessLoading] = React.useState(false)
  const [contractLoading, setContractLoading] = React.useState(false)
  const [matchLoading, setMatchLoading] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [maintenanceBusy, setMaintenanceBusy] = React.useState('')
  const [materialMasterIndexResult, setMaterialMasterIndexResult] = React.useState(null)
  const [materialMergeGroup, setMaterialMergeGroup] = React.useState(null)
  const [materialSimilarityMergeRequest, setMaterialSimilarityMergeRequest] = React.useState(null)
  const materialSimilarityPendingRef = React.useRef({})
  const materialSimilaritySubmitCheckRef = React.useRef({})
  const [confirmingAction, setConfirmingAction] = React.useState('')
  const [candidateDetail, setCandidateDetail] = React.useState(null)
  const [candidateDetailLoading, setCandidateDetailLoading] = React.useState(false)
  const [agentReviewDetail, setAgentReviewDetail] = React.useState(null)
  const [processCardDetail, setProcessCardDetail] = React.useState(null)
  const [productProfilePreview, setProductProfilePreview] = React.useState(null)
  const [manualProfileDialog, setManualProfileDialog] = React.useState(null)
  const [reparseDialog, setReparseDialog] = React.useState(null)
  const setNotice = React.useCallback((nextNotice) => {
    if (!nextNotice || !nextNotice.message) {
      return
    }
    const level = nextNotice.type === 'error' ? 'error' : nextNotice.type === 'success' ? 'success' : 'info'
    notify(level, nextNotice.message)
  }, [])
  const [drafts, setDrafts] = React.useState({})
  const [matchDraft, setMatchDraft] = React.useState({
    contractId: '',
    productsJson: '',
    retrievalProvider: 'multi',
    knowledgebaseId: '',
    topK: '5'
  })
  const viewVariant = getViewVariant(context)

  const setActiveTab = React.useCallback((tab, options) => {
    const variant = getViewVariant(context)
    const nextTab = isVisibleTab(tab, variant) ? tab : getDefaultActiveTab(variant)
    setActiveTabState(nextTab)
    if (!options || options.persist !== false) {
      writeStoredActiveTab(nextTab, variant)
    }
  }, [context])

  window.__bomAppSetContext = setContext
  window.__bomAppHandleHostEvent = (event) => {
    if (
      event &&
      (event.toolName === bomArtifactName('find_similar_material_masters') ||
        event.toolName === bomArtifactName('submit_material_master_similarity_recommendation'))
    ) {
      logMaterialSimilarityDebug('host event entry', {
        type: event.type,
        toolName: event.toolName,
        toolCallId: event.toolCallId,
        clientMessageId: event.clientMessageId,
        data: event.data
      })
    }
    void handleHostEvent(event)
  }

  React.useEffect(() => {
    if (!context) return
    const nextQuery = buildQuery(context)
    setQuery(nextQuery)
    const variant = getViewVariant(context)
    const tabFromQuery = activeTabFromViewMode((nextQuery.parameters || {}).viewMode, variant)
    const nextTab = tabFromQuery || readStoredActiveTab(variant)
    setActiveTab(nextTab, { persist: false })
    if (variant === 'technical-notice') {
      loadTechnicalNoticeData(nextQuery)
      return
    }
    if (variant === 'profile') {
      if (nextTab === 'materialMaster') {
        loadMaterialMasterData(nextQuery)
      } else {
        loadMaintenanceData(nextQuery)
      }
      return
    }
    loadProcessData(nextQuery)
    loadContractData(nextQuery)
    loadMatchData(nextQuery)
  }, [context, setActiveTab])

  React.useEffect(() => {
    reportResize()
  }, [data, maintenanceData, materialMasterData, technicalNoticeData, technicalNoticeTabs, activeTechnicalNoticeId, technicalNoticeTabData, processData, contractData, matchData, candidateDetail, agentReviewDetail, processCardDetail, productProfilePreview, manualProfileDialog, reparseDialog, materialMergeGroup, materialSimilarityMergeRequest, activeTab, mode, loading, maintenanceLoading, materialMasterLoading, technicalNoticeLoading, processLoading, contractLoading, matchLoading, candidateDetailLoading, drafts, preview, selectedFile, matchDraft, contractSearch, selectedContractId, confirmingAction])

  React.useEffect(() => {
    if (!context) return
    const variant = getViewVariant(context)
    if (variant === 'profile' && activeTab === 'materialMaster') {
      loadMaterialMasterData(query)
    }
    if (variant === 'technical-notice' && activeTab === 'technicalNotices') {
      loadTechnicalNoticeData(query)
    }
  }, [activeTab])

  async function loadData(nextQuery) {
    setLoading(true)
    setNotice(null)
    try {
      const response = await request('requestData', { query: nextQuery || query })
      const nextData = response.data || {}
      setData(nextData)
      setDrafts(buildDrafts(nextData.items || []))
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setLoading(false)
    }
  }

  async function loadMaintenanceData(baseQuery?, rootId?) {
    const querySource = baseQuery || query
    const maintenanceQuery = Object.assign({}, querySource, {
      parameters: Object.assign({}, querySource.parameters || {}, {
        viewMode: 'productProfiles'
      })
    })
    if (arguments.length > 1) {
      if (rootId) {
        maintenanceQuery.parameters.rootId = rootId
      } else {
        delete maintenanceQuery.parameters.rootId
      }
    }
    setMaintenanceLoading(true)
    try {
      const response = await request('requestData', { query: maintenanceQuery })
      setMaintenanceData(response.data || { items: [], meta: {} })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setMaintenanceLoading(false)
    }
  }

  async function loadMaterialMasterData(baseQuery?, searchText?, options?) {
    const querySource = baseQuery || query
    const parameters = Object.assign({}, querySource.parameters || {}, {
      viewMode: 'materialMaster'
    })
    if (options && Object.prototype.hasOwnProperty.call(options, 'standardOnly')) {
      if (options.standardOnly) {
        parameters.standardOnly = 'true'
      } else {
        delete parameters.standardOnly
      }
    }
    const materialQuery = Object.assign({}, querySource, {
      page: (options && options.page) || querySource.page || 1,
      pageSize: 20,
      search: searchText !== undefined ? searchText : querySource.search,
      parameters
    })
    setMaterialMasterLoading(true)
    try {
      const response = await request('requestData', { query: materialQuery })
      setMaterialMasterData(response.data || { items: [], summary: {}, meta: {} })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setMaterialMasterLoading(false)
    }
  }

  async function loadTechnicalNoticeData(baseQuery?) {
    const querySource = baseQuery || query
    const parameters = Object.assign({}, querySource.parameters || {})
    delete parameters.noticeId
    delete parameters.noticeNo
    delete parameters.workOrderNo
    const noticeQuery = Object.assign({}, querySource, {
      parameters
    })
    setTechnicalNoticeLoading(true)
    try {
      const response = await request('requestData', { query: noticeQuery })
      setTechnicalNoticeData(response.data || { items: [], summary: {}, meta: {} })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setTechnicalNoticeLoading(false)
    }
  }

  async function loadTechnicalNoticeDetail(baseQuery, noticeId, options?) {
    if (!noticeId) {
      return null
    }
    const querySource = baseQuery || query
    const noticeQuery = Object.assign({}, querySource, {
      parameters: Object.assign({}, querySource.parameters || {}, {
        noticeId
      })
    })
    const showLoading = !options || options.loading !== false
    if (showLoading) {
      setTechnicalNoticeLoading(true)
    }
    try {
      const response = await request('requestData', { query: noticeQuery })
      const nextData = response.data || { items: [], summary: {}, meta: {} }
      setTechnicalNoticeTabData((current) =>
        Object.assign({}, current, {
          [noticeId]: nextData
        })
      )
      const knowledgebaseOptions = getKnowledgebaseOptions(nextData)
      setTechnicalNoticeMatchDrafts((current) =>
        Object.assign({}, current, {
          [noticeId]: Object.assign(
            {
              retrievalProvider: 'dual',
              topK: '5',
              scoreThreshold: '',
              knowledgebaseId: (knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || ''
            },
            current[noticeId] || {}
          )
        })
      )
      return nextData
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
      return null
    } finally {
      if (showLoading) {
        setTechnicalNoticeLoading(false)
      }
    }
  }

  async function loadProcessData(baseQuery?, contractId?, runId?) {
    const querySource = baseQuery || query
    const parameters = Object.assign({}, querySource.parameters || {}, {
      viewMode: 'process'
    })
    if (arguments.length > 1) {
      if (contractId) {
        parameters.contractId = contractId
      } else {
        delete parameters.contractId
      }
      delete parameters.contractNo
    }
    if (arguments.length > 2) {
      if (runId) {
        parameters.runId = runId
      } else {
        delete parameters.runId
      }
    }
    const processQuery = Object.assign({}, querySource, {
      parameters
    })
    setProcessLoading(true)
    try {
      const response = await request('requestData', { query: processQuery })
      setProcessData(response.data || { items: [], summary: {}, meta: {} })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setProcessLoading(false)
    }
  }

  async function loadContractData(baseQuery?, searchText?, page?, pageSize?) {
    const querySource = baseQuery || query
    const summary = (contractData && contractData.summary) || {}
    const contractQuery = Object.assign({}, querySource, {
      page: page || 1,
      pageSize: pageSize || summary.pageSize || 20,
      search: searchText !== undefined ? searchText : contractSearch,
      sortBy: 'updatedAt',
      sortDirection: 'desc',
      parameters: Object.assign({}, querySource.parameters || {}, {
        viewMode: 'contracts'
      })
    })
    setContractLoading(true)
    try {
      const response = await request('requestData', { query: contractQuery })
      const nextData = response.data || { items: [], summary: {} }
      const items = nextData.items || []
      setContractData(nextData)
      setSelectedContractId((current) =>
        current && items.some((item) => item.id === current)
          ? current
          : (items[0] && items[0].id) || ''
      )
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setContractLoading(false)
    }
  }

  async function loadMatchData(baseQuery?, contractNo?) {
    const querySource = baseQuery || query
    const parameters = Object.assign({}, querySource.parameters || {}, {
      viewMode: 'matches'
    })
    if (contractNo !== undefined) {
      delete parameters.runId
      if (contractNo) {
        parameters.contractNo = contractNo
      } else {
        delete parameters.contractNo
      }
    }
    const matchQuery = Object.assign({}, querySource, {
      parameters
    })
    setMatchLoading(true)
    try {
      const response = await request('requestData', { query: matchQuery })
      const nextData = response.data || { items: [], summary: {} }
      setMatchData(nextData)
      setMatchDraft((current) => normalizeMatchDraftDefaults(current, nextData))
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setMatchLoading(false)
    }
  }

  async function openCandidateDetail(row, candidate) {
    if (!row || !row.id || !candidate) return
    const querySource = query || { page: 1, pageSize: 50, parameters: {} }
    const detailQuery = Object.assign({}, querySource, {
      parameters: Object.assign({}, querySource.parameters || {}, {
        viewMode: 'candidateBomDetail',
        matchId: row.id,
        candidateRank: candidate.rank,
        candidateKey: candidate.candidateKey
      })
    })
    setCandidateDetailLoading(true)
    try {
      const response = await request('requestData', { query: detailQuery })
      setCandidateDetail((response.data && response.data.meta) || null)
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setCandidateDetailLoading(false)
    }
  }

  async function acceptCandidateFromDetail(detail) {
    const match = detail && detail.match
    const candidate = detail && detail.candidate
    if (!match || !match.id || !candidate) return
    await runMatchAction('accept_match', match.id, {
      selectedCandidateKey: candidate.candidateKey
    })
    setCandidateDetail(null)
  }

  function getEventOutput(event) {
    const data = (event && event.data) || {}
    return isObject(data.output) ? data.output : data
  }

  function parseJsonObjectText(value) {
    if (typeof value !== 'string') {
      return null
    }
    const trimmed = value.trim()
    const jsonText = trimmed.startsWith('```')
      ? trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
      : trimmed
    try {
      const parsed = JSON.parse(jsonText)
      return isObject(parsed) || Array.isArray(parsed) ? parsed : null
    } catch (_error) {
      return null
    }
  }

  function isMaterialSimilarityOutput(value) {
    return isObject(value) && (isObject(value.sourceMaterial) || Array.isArray(value.recommendedCandidates))
  }

  function parseToolPayload(value, depth = 0) {
    const currentDepth = typeof depth === 'number' ? depth : 0
    if (currentDepth > 8 || value === null || value === undefined) {
      return null
    }
    const parsedText = parseJsonObjectText(value)
    if (parsedText) {
      return parseToolPayload(parsedText, currentDepth + 1)
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        const parsedItem = parseToolPayload(item, currentDepth + 1)
        if (parsedItem) {
          return parsedItem
        }
      }
      return null
    }
    if (!isObject(value)) {
      return null
    }
    if (isMaterialSimilarityOutput(value)) {
      return value
    }
    const nestedKeys = ['output', 'result', 'data', 'value', 'response', 'toolOutput', 'toolResult', 'content', 'text', 'message']
    for (const key of nestedKeys) {
      if (Object.prototype.hasOwnProperty.call(value, key)) {
        const parsedNested = parseToolPayload(value[key], currentDepth + 1)
        if (parsedNested) {
          return parsedNested
        }
      }
    }
    return null
  }

  function getStructuredToolOutput(event) {
    const data = (event && event.data) || {}
    return parseToolPayload(data.output) || parseToolPayload(data.result) || parseToolPayload(data) || {}
  }

  function logMaterialSimilarityDebug(stage, payload) {
    try {
      console.info(`[BOM material similarity] ${stage}`, payload)
      console.info(`[BOM material similarity] ${stage} JSON`, JSON.stringify(payload, null, 2))
    } catch (_error) {
      console.info(`[BOM material similarity] ${stage}`, payload)
    }
  }

  function findMaterialMasterInData(materialMasterId, materialNo) {
    const items = (materialMasterData && materialMasterData.items) || []
    return items.find(
      (item) =>
        Boolean(materialMasterId && item.id === materialMasterId) ||
        Boolean(materialNo && item.materialNo === materialNo)
    ) || null
  }

  function buildMaterialSimilarityMergeRequestFromOutput(output, fallbackSourceMaterial) {
    const safeOutput = isObject(output) ? output : {}
    const sourceMaterial =
      (isObject(safeOutput.sourceMaterial) && safeOutput.sourceMaterial) ||
      (isObject(fallbackSourceMaterial) && fallbackSourceMaterial) ||
      findMaterialMasterInData(safeOutput.materialMasterId, safeOutput.materialNo || safeOutput.sourceMaterialNo)
    const candidateSource = Array.isArray(safeOutput.recommendedCandidates) ? safeOutput.recommendedCandidates : safeOutput.candidates
    const candidates = Array.isArray(candidateSource)
      ? candidateSource.filter((candidate) => isObject(candidate))
      : []
    logMaterialSimilarityDebug('build merge request from output', {
      hasSourceMaterial: Boolean(sourceMaterial),
      sourceMaterialNo: sourceMaterial && sourceMaterial.materialNo,
      sourceMaterialId: sourceMaterial && sourceMaterial.id,
      recommendedCount: Array.isArray(safeOutput.recommendedCandidates) ? safeOutput.recommendedCandidates.length : null,
      candidateCount: candidates.length,
      clientMessageId: safeOutput.clientMessageId || (isObject(safeOutput.review) ? safeOutput.review.clientMessageId : ''),
      outputKeys: Object.keys(safeOutput)
    })
    if (!sourceMaterial) {
      return null
    }
    return {
      requestId: `${safeOutput.clientMessageId || Date.now()}`,
      sourceMaterial,
      candidates,
      rejectedCandidates: Array.isArray(safeOutput.rejectedCandidates)
        ? safeOutput.rejectedCandidates.filter((candidate) => isObject(candidate))
        : [],
      review: isObject(safeOutput.review) ? safeOutput.review : null,
      summary: safeOutput.summary || (isObject(safeOutput.review) ? safeOutput.review.summary : ''),
      openQuestions: safeOutput.openQuestions || (isObject(safeOutput.review) ? safeOutput.review.openQuestions : []),
      defaultMergeCandidates: Array.isArray(safeOutput.recommendedCandidates),
      query: safeOutput.query || '',
      topK: safeOutput.topK || candidates.length,
      total: safeOutput.total || candidates.length,
      clientMessageId: safeOutput.clientMessageId || (isObject(safeOutput.review) ? safeOutput.review.clientMessageId : '')
    }
  }

  function isToolEventInProgress(event) {
    const status = event && event.data && event.data.status
    return status === 'running' || status === 'queued' || status === 'pending' || status === 'in_progress'
  }

  function withQueryParameters(baseQuery, parameters) {
    const source = baseQuery || { page: 1, pageSize: 50, parameters: {} }
    const nextParameters = Object.assign({}, source.parameters || {}, parameters || {})
    Object.keys(nextParameters).forEach((key) => {
      const value = nextParameters[key]
      if (value === undefined || value === null || value === '') {
        delete nextParameters[key]
      }
    })
    return Object.assign({}, source, {
      page: 1,
      parameters: nextParameters
    })
  }

  async function handleHostEvent(event) {
    if (!context || !event || event.type !== 'assistant.tool.completed') {
      if (event && event.toolName === bomArtifactName('submit_material_master_similarity_recommendation')) {
        logMaterialSimilarityDebug('host event ignored before handler', {
          hasContext: Boolean(context),
          type: event.type,
          toolName: event.toolName
        })
      }
      return
    }

    const output = getEventOutput(event)
    const variant = getViewVariant(context)
    if (
      event.toolName === bomArtifactName('find_similar_material_masters') ||
      event.toolName === bomArtifactName('submit_material_master_similarity_recommendation')
    ) {
      logMaterialSimilarityDebug('handle tool event accepted', {
        variant,
        type: event.type,
        toolName: event.toolName,
        status: event.data && event.data.status,
        pendingClientMessageIds: Object.keys(materialSimilarityPendingRef.current || {}),
        output
      })
    }

    if (variant === 'profile') {
      if (event.toolName === bomArtifactName('upsert_material_master')) {
        setActiveTab('materialMaster')
        await loadMaterialMasterData(query)
        return
      }
      if (
        event.toolName === bomArtifactName('reindex_material_masters_to_knowledgebase') ||
        event.toolName === bomArtifactName('confirm_material_master_merge') ||
        event.toolName === bomArtifactName('unmerge_material_master')
      ) {
        setActiveTab('materialMaster')
        await loadMaterialMasterData(query)
        return
      }
      if (event.toolName === bomArtifactName('find_similar_material_masters')) {
        if (isToolEventInProgress(event)) {
          return
        }
        await loadMaterialMasterData(query)
        return
      }
      if (event.toolName === bomArtifactName('submit_material_master_similarity_recommendation')) {
        if (isToolEventInProgress(event)) {
          logMaterialSimilarityDebug('submit recommendation event skipped as in-progress', {
            status: event.data && event.data.status,
            data: event.data
          })
          scheduleMaterialSimilaritySubmitCheck('submit-tool-running', 900)
          return
        }
        const similarityOutput = getStructuredToolOutput(event)
        logMaterialSimilarityDebug('submit recommendation structured output', similarityOutput)
        const mergeRequest = buildMaterialSimilarityMergeRequestFromOutput(similarityOutput, null)
        logMaterialSimilarityDebug('submit recommendation merge request from event', mergeRequest)
        if (mergeRequest && openMaterialSimilarityMergeRequest(mergeRequest)) {
          if (mergeRequest.clientMessageId) {
            delete materialSimilarityPendingRef.current[mergeRequest.clientMessageId]
          }
          await loadMaterialMasterData(query)
          return
        }
        const clientMessageId =
          similarityOutput.clientMessageId ||
          (isObject(similarityOutput.review) ? similarityOutput.review.clientMessageId : '') ||
          event.clientMessageId ||
          event.toolCallId ||
          ''
        logMaterialSimilarityDebug('submit recommendation fallback to pending review', {
          clientMessageId,
          pendingClientMessageIds: Object.keys(materialSimilarityPendingRef.current || {})
        })
        const opened = await tryOpenPendingMaterialSimilarityReviews(clientMessageId)
        logMaterialSimilarityDebug('submit recommendation pending fallback result', {
          opened,
          clientMessageId,
          pendingClientMessageIds: Object.keys(materialSimilarityPendingRef.current || {})
        })
        await loadMaterialMasterData(query)
        return
      }
      if (event.toolName === bomArtifactName('upsert_manual_product_profile') || event.toolName === bomArtifactName('update_product_profile_text_field')) {
        setActiveTab('productProfiles')
        await loadMaintenanceData(query)
        return
      }
      if (event.toolName === bomArtifactName('update_imported_bom_profile')) {
        setActiveTab('productProfiles')
        await loadMaintenanceData(query, output.rootId)
        return
      }
      if (event.toolName === bomArtifactName('index_imported_boms_to_knowledgebase')) {
        await loadMaintenanceData(query)
      }
      return
    }

    if (variant === 'technical-notice') {
      if (
        [
          bomArtifactName('bind_technical_notice_original_bom'),
          bomArtifactName('upsert_technical_notice'),
          bomArtifactName('upsert_technical_notice_change_line'),
          bomArtifactName('finalize_technical_notice_parse'),
          bomArtifactName('match_technical_notice_materials'),
          bomArtifactName('reindex_material_masters_to_knowledgebase'),
          bomArtifactName('confirm_material_master_merge'),
          bomArtifactName('unmerge_material_master'),
          bomArtifactName('save_technical_notice_line_review'),
          bomArtifactName('report_technical_notice_parse_failure')
        ].includes(event.toolName)
      ) {
        setActiveTab('technicalNotices')
        await loadTechnicalNoticeData(query)
        if (output.noticeId) {
          await openTechnicalNoticeTabById(output.noticeId)
        } else if (activeTechnicalNoticeId) {
          await loadTechnicalNoticeDetail(query, activeTechnicalNoticeId)
        }
        return
      }
      return
    }

    if ([bomArtifactName('upsert_parsed_contract'), bomArtifactName('upsert_contract_product_line'), bomArtifactName('finalize_parsed_contract')].includes(event.toolName)) {
      setActiveTab('process')
      if (output.contractId) {
        setSelectedContractId(output.contractId)
      }
      await loadProcessData(query, output.contractId)
      await loadContractData(query, contractSearch, 1)
      await loadMatchData(query)
      return
    }

    if (event.toolName === bomArtifactName('match_contract_products')) {
      const nextQuery = withQueryParameters(
        query,
        output.contractNo
          ? {
              runId: undefined,
              contractNo: output.contractNo
            }
          : {
              runId: output.runId
            }
      )
      setQuery(nextQuery)
      setActiveTab('matches')
      await loadProcessData(nextQuery)
      await loadMatchData(nextQuery)
      return
    }

    if (event.toolName === bomArtifactName('save_contract_match_ai_review')) {
      setActiveTab('matches')
      await loadProcessData(query)
      await loadMatchData(query)
      return
    }

    if (event.toolName === bomArtifactName('generate_contract_pbom')) {
      setActiveTab('process')
      await loadProcessData(query, output.contractId, output.runId)
      return
    }

    if (event.toolName === bomArtifactName('index_imported_boms_to_knowledgebase')) {
      await loadMatchData(query)
      return
    }

    if (event.toolName === bomArtifactName('update_imported_bom_profile')) {
      await loadMaintenanceData(query, output.rootId)
      return
    }

    if (event.toolName === bomArtifactName('report_contract_reparse_failure')) {
      setActiveTab('contracts')
      await loadProcessData(query)
      await loadContractData(query, contractSearch, 1)
    }
  }

  async function runAction(actionKey, targetId, input) {
    const actionBusyKey = `${actionKey}:${targetId || 'workOrder'}`
    setBusy(actionBusyKey)
    setNotice(null)
    try {
      const response = await executeAction(actionKey, targetId, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, createTranslator(context)('operationDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.refresh !== false) {
        await loadData(query)
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function runMatchAction(actionKey, targetId, input?) {
    const actionBusyKey = `${actionKey}:${targetId || 'match'}`
    setBusy(actionBusyKey)
    setNotice(null)
    try {
      const response = await executeAction(actionKey, targetId, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, createTranslator(context)('operationDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.refresh !== false) {
        await loadMatchData(query)
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function reviewMatchWithAssistant(row) {
    if (!row || !row.id) return
    const busyKey = `prepare_match_ai_review_chat_message:${row.id}`
    setBusy(busyKey)
    setNotice(null)
    let prepared = null
    try {
      const preparedResponse = await executeAction(
        'prepare_match_ai_review_chat_message',
        row.id,
        {
          matchId: row.id,
          limit: 5
        },
        query.parameters
      )
      const preparedResult = preparedResponse.result || {}
      if (preparedResult.success === false) {
        throw new Error(resolveText(preparedResult.message, t('actionFailed'), context))
      }
      prepared = preparedResult.data || {}
      const payload = prepared.payload || {}
      const commandResponse = await withTimeout(
        invokeClientCommand(prepared.commandKey || 'assistant.chat.send_message', payload),
        15000,
        t('aiReviewSendFailed')
      )
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('actionFailed'))
      }
      await executeAction(
        'mark_match_ai_review_dispatched',
        row.id,
        {
          matchId: row.id,
          conversationId: commandResult.conversationId,
          threadId: commandResult.threadId,
          clientMessageId: commandResult.clientMessageId || payload.clientMessageId
        },
        query.parameters
      )

      const message = t('aiReviewSentToAssistant')
      setNotice({ type: 'success', message })
      notify('success', message)
      await loadMatchData(query)
    } catch (error) {
      const message = error.message || t('actionFailed')
      try {
        await executeAction(
          'mark_match_ai_review_failed',
          row.id,
          {
            matchId: row.id,
            clientMessageId: prepared && prepared.payload && prepared.payload.clientMessageId,
            errorMessage: message
          },
          query.parameters
        )
        await loadMatchData(query)
      } catch (_markError) {
        // Keep the original send error visible to the user.
      }
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function runContractAction(actionKey, targetId, input) {
    const actionBusyKey = `${actionKey}:${targetId || (input && input.contractId) || 'contract'}`
    const summary = (contractData && contractData.summary) || {}
    setBusy(actionBusyKey)
    setNotice(null)
    try {
      const response = await executeAction(actionKey, targetId, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, createTranslator(context)('operationDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.refresh !== false) {
        setConfirmingAction('')
        await loadContractData(query, contractSearch, summary.page || 1, summary.pageSize || 20)
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  function openReparseContractDialog(contract) {
    if (!contract || !contract.id) return
    const defaultPackageId = contract.referencePackageId || ''
    setReparseDialog({
      contract,
      referencePackageId: defaultPackageId,
      forceReferencePackage: Boolean(defaultPackageId)
    })
  }

  function closeReparseContractDialog() {
    setReparseDialog(null)
  }

  function updateReparseDialog(patch) {
    setReparseDialog((current) => (current ? Object.assign({}, current, patch) : current))
  }

  async function submitReparseContractDialog(dialog) {
    if (!dialog || !dialog.contract) return
    await reparseContractWithAssistant(dialog.contract, {
      referencePackageId: dialog.referencePackageId || '',
      forceReferencePackage: Boolean(dialog.forceReferencePackage)
    })
  }

  async function reparseContractWithAssistant(contract, options?) {
    const contractId = contract && contract.id
    if (!contractId) return
    const summary = (contractData && contractData.summary) || {}
    const selectedPackage = options && options.referencePackageId
      ? findReferencePackageOption(contractData, options.referencePackageId)
      : null
    const busyKey = `reparse_contract_document:${contractId}`
    setBusy(busyKey)
    setNotice(null)
    let prepared = null
    try {
      const preparedResponse = await executeAction(
        'prepare_contract_reparse_chat_message',
        null,
        {
          contractId,
          referencePackageId: (selectedPackage && selectedPackage.id) || undefined,
          referencePackageCode: selectedPackage ? selectedPackage.packageCode : undefined,
          referencePackageVersion: selectedPackage ? selectedPackage.version : undefined,
          referenceBindingMode: selectedPackage ? 'reference_package' : undefined,
          forceReferencePackage: options && options.forceReferencePackage
        },
        query.parameters
      )
      const preparedResult = preparedResponse.result || {}
      if (preparedResult.success === false) {
        throw new Error(resolveText(preparedResult.message, t('actionFailed'), context))
      }
      prepared = preparedResult.data || {}
      const payload = prepared.payload || {}
      const commandResponse = await withTimeout(
        invokeClientCommand(prepared.commandKey || 'assistant.chat.send_message', payload),
        15000,
        'Assistant ChatKit 未响应，未发送重新解析消息。'
      )
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('actionFailed'))
      }
      await executeAction(
        'mark_contract_reparse_dispatched',
        null,
        {
          contractId,
          reparseJobId: prepared.job && prepared.job.id,
          conversationId: commandResult.conversationId,
          threadId: commandResult.threadId,
          clientMessageId: commandResult.clientMessageId || payload.clientMessageId
        },
        query.parameters
      )

      const message = t('reparseSentToAssistant')
      notify('success', message)
      setReparseDialog(null)
      await loadContractData(query, contractSearch, summary.page || 1, summary.pageSize || 20)
    } catch (error) {
      const message = error.message || t('actionFailed')
      if (prepared && prepared.job && prepared.job.id) {
        try {
          await executeAction(
            'mark_contract_reparse_failed',
            null,
            {
              contractId,
              reparseJobId: prepared.job.id,
              errorMessage: message
            },
            query.parameters
          )
          await loadContractData(query, contractSearch, summary.page || 1, summary.pageSize || 20)
        } catch (_markError) {
          // Keep the original ChatKit dispatch error visible to the user.
        }
      }
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function deleteContract(contract) {
    const contractId = contract && contract.id
    if (!contractId) return
    const contractNo = contract.contractNo || (contract.contract && contract.contract.contractNo) || contractId
    const confirmKey = `delete_contract_document:${contractId}`
    if (confirmingAction !== confirmKey) {
      setConfirmingAction(confirmKey)
      notify('info', t('confirmDeleteContract', { name: contractNo }))
      return
    }
    await runContractAction('delete_contract_document', contractId, {
      contractId,
      contractNo
    })
  }

  async function deleteContractProductLine(contract, product) {
    const contractId = contract && contract.id
    const lineNo = product && product.lineNo
    if (!contractId || lineNo === undefined || lineNo === null || lineNo === '') return
    const contractNo = contract.contractNo || (contract.contract && contract.contract.contractNo) || contractId
    const confirmKey = `delete_contract_product_line:${contractId}:${lineNo}`
    if (confirmingAction !== confirmKey) {
      setConfirmingAction(confirmKey)
      notify('info', t('confirmDeleteProductLine', { contractNo, lineNo }))
      return
    }
    await runContractAction('delete_contract_product_line', `${contractId}:${lineNo}`, {
      contractId,
      contractNo,
      lineNo: String(lineNo)
    })
  }

  async function previewSelectedFile() {
    if (!selectedFile) {
      setNotice({ type: 'error', message: t('noFile') })
      return
    }
    setMaintenanceBusy('preview')
    setNotice(null)
    try {
      const response = await executeFileAction('preview_material_excel', selectedFile, null, query.parameters)
      const result = response.result || {}
      const data = result.data || null
      setPreview(data)
      const message = resolveText(result.message, t('previewReady'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function commitSelectedFile() {
    if (!selectedFile) {
      setNotice({ type: 'error', message: t('noFile') })
      return
    }
    if (!preview || preview.canCommit === false) {
      setNotice({ type: 'error', message: t('canNotCommit') })
      return
    }
    setMaintenanceBusy('commit')
    setNotice(null)
    try {
      const response = await executeFileAction('commit_material_excel', selectedFile, null, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('importDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      setPreview(null)
      await loadMaintenanceData(query, result.data && result.data.rootId)
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function deleteImportedRoot(root) {
    const rootId = root && root.id
    if (!rootId) {
      return
    }
    const rootName = [root.itemNumber, root.name || root.chineseDescription, root.version].filter(Boolean).join(' / ') || rootId
    const confirmKey = `delete_import:${rootId}`
    if (confirmingAction !== confirmKey) {
      setConfirmingAction(confirmKey)
      notify('info', t('confirmDeleteImport', { name: rootName }))
      return
    }

    setMaintenanceBusy(`delete:${rootId}`)
    setNotice(null)
    try {
      const response = await executeAction('delete_material_tree', rootId, { rootId }, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('deleteImportDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        return
      }
      setConfirmingAction('')
      setPreview(null)
      const currentRootId = maintenanceData && maintenanceData.meta && maintenanceData.meta.selectedRootId
      await loadMaintenanceData(query, currentRootId && currentRootId !== rootId ? currentRootId : '')
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function understandImportedBomProfile(root) {
    const rootId = root && root.id
    if (!rootId) {
      return
    }
    const busyKey = `prepare_imported_bom_profile_ai_understanding_chat_message:${rootId}`
    setMaintenanceBusy(busyKey)
    setNotice(null)
    let prepared = null
    try {
      const preparedResponse = await executeAction(
        'prepare_imported_bom_profile_ai_understanding_chat_message',
        rootId,
        {
          rootId,
          limit: 80
        },
        query.parameters
      )
      const preparedResult = preparedResponse.result || {}
      if (preparedResult.success === false) {
        throw new Error(resolveText(preparedResult.message, t('actionFailed'), context))
      }
      prepared = preparedResult.data || {}
      const payload = prepared.payload || {}
      const commandResponse = await withTimeout(
        invokeClientCommand(prepared.commandKey || 'assistant.chat.send_message', payload),
        15000,
        t('aiProfileSendFailed')
      )
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('actionFailed'))
      }
      await executeAction(
        'mark_imported_bom_profile_understanding_dispatched',
        rootId,
        {
          rootId,
          conversationId: commandResult.conversationId,
          threadId: commandResult.threadId,
          clientMessageId: commandResult.clientMessageId || payload.clientMessageId
        },
        query.parameters
      )

      const message = t('aiProfileSentToAssistant')
      setNotice({ type: 'success', message })
      notify('success', message)
      await loadMaintenanceData(query, rootId)
    } catch (error) {
      const message = error.message || t('actionFailed')
      try {
        await executeAction(
          'mark_imported_bom_profile_understanding_failed',
          rootId,
          {
            rootId,
            clientMessageId: prepared && prepared.payload && prepared.payload.clientMessageId,
            errorMessage: message
          },
          query.parameters
        )
        await loadMaintenanceData(query, rootId)
      } catch (_markError) {
        // Keep the original ChatKit dispatch error visible to the user.
      }
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  function openManualProfileDialog() {
    setManualProfileDialog({
      profileKey: '',
      title: '',
      itemNumber: '',
      productCode: '',
      version: '',
      status: 'active',
      summary: '',
      sourceNote: '',
      basicProfileText: '',
      relationProfileText: '',
      tableProfileText: ''
    })
  }

  function openEditManualProfileDialog(row) {
    const profile = (row && row.productProfile) || {}
    const profileId = profile.id || profile.profileId
    if (!profileId) {
      notify('error', t('actionFailed'))
      return
    }
    setManualProfileDialog({
      profileId,
      profileKey: profile.profileKey || '',
      title: profile.title || row.name || '',
      itemNumber: profile.itemNumber || row.itemNumber || '',
      productCode: profile.productCode || '',
      version: profile.version || row.version || '',
      status: profile.status || 'active',
      summary: profile.summary || '',
      sourceNote: '',
      basicProfileText: profile.basicProfileText || '',
      relationProfileText: profile.relationProfileText || '',
      tableProfileText: profile.tableProfileText || ''
    })
  }

  function closeManualProfileDialog() {
    setManualProfileDialog(null)
  }

  function updateManualProfileDialog(patch) {
    setManualProfileDialog((current) => (current ? Object.assign({}, current, patch) : current))
  }

  async function submitManualProfileDialog(dialog) {
    if (!dialog) {
      return
    }
    const title = String(dialog.title || '').trim()
    const basicProfileText = String(dialog.basicProfileText || '').trim()
    const relationProfileText = String(dialog.relationProfileText || '').trim()
    const tableProfileText = String(dialog.tableProfileText || '').trim()
    if (!title) {
      notify('error', t('manualProfileTitleRequired'))
      return
    }
    if (!basicProfileText && !relationProfileText && !tableProfileText) {
      notify('error', t('productProfileTextRequired'))
      return
    }
    setMaintenanceBusy('upsert_manual_product_profile:manual')
    setNotice(null)
    try {
      const input = {
        profileId: String(dialog.profileId || '').trim() || undefined,
        profileKey: String(dialog.profileKey || '').trim() || undefined,
        title,
        itemNumber: String(dialog.itemNumber || '').trim() || undefined,
        productCode: String(dialog.productCode || '').trim() || undefined,
        version: String(dialog.version || '').trim() || undefined,
        status: dialog.status || 'active',
        summary: String(dialog.summary || '').trim() || undefined,
        sourceNote: String(dialog.sourceNote || '').trim() || undefined,
        basicProfileText: basicProfileText || undefined,
        relationProfileText: relationProfileText || undefined,
        tableProfileText: tableProfileText || undefined
      }
      const response = await executeAction('upsert_manual_product_profile', null, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('manualProfileSaved'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        return
      }
      setManualProfileDialog(null)
      await loadMaintenanceData(query)
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function deleteManualProductProfile(row) {
    const profile = (row && row.productProfile) || {}
    const profileId = profile.id || profile.profileId
    if (!profileId) {
      return
    }
    const profileName = [profile.title || row.name, profile.itemNumber || row.itemNumber, profile.version || row.version]
      .filter(Boolean)
      .join(' / ') || profileId
    const confirmKey = `delete_manual_product_profile:${profileId}`
    if (confirmingAction !== confirmKey) {
      setConfirmingAction(confirmKey)
      notify('info', t('confirmDeleteProductProfile', { name: profileName }))
      return
    }

    setMaintenanceBusy(confirmKey)
    setNotice(null)
    try {
      const response = await executeAction('delete_manual_product_profile', profileId, { profileId }, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('manualProfileDeleted'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        return
      }
      setConfirmingAction('')
      if (productProfilePreview && productProfilePreview.productProfile && productProfilePreview.productProfile.id === profileId) {
        setProductProfilePreview(null)
      }
      await loadMaintenanceData(query)
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function saveMaterialMaster(input) {
    setMaintenanceBusy('upsert_material_master')
    setNotice(null)
    try {
      const response = await executeAction('upsert_material_master', input.materialId || null, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('materialMasterSaved'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        await loadMaterialMasterData(query)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function toggleMaterialMaster(item) {
    if (!item) return
    await saveMaterialMaster({
      materialId: item.id,
      materialNo: item.materialNo,
      materialName: item.materialName,
      specification: item.specification,
      category: item.category,
      unit: item.unit,
      status: item.status === 'inactive' ? 'active' : 'inactive',
      aliases: item.aliases,
      keywords: item.keywords,
      description: item.description,
      sourceNote: item.sourceNote
    })
  }

  async function searchMaterialMaster(searchText, options?) {
    await loadMaterialMasterData(
      Object.assign({}, query, {
        page: 1,
        pageSize: 20,
        search: searchText,
        parameters: Object.assign({}, query.parameters || {}, {
          standardOnly: options && options.standardOnly ? 'true' : undefined
        })
      }),
      searchText,
      options
    )
  }

  function changeMaterialMasterPage(page) {
    const summary = (materialMasterData && materialMasterData.summary) || {}
    loadMaterialMasterData(query, summary.search || '', {
      page,
      standardOnly: Boolean(summary.standardOnly)
    })
  }

  async function searchStandardMaterialMasters(searchText) {
    try {
      const response = await executeAction(
        'search_standard_material_masters',
        null,
        {
          query: searchText,
          limit: 20
        },
        query.parameters
      )
      const result = response.result || {}
      if (result.success === false) {
        throw new Error(resolveText(result.message, t('actionFailed'), context))
      }
      return (result.data && Array.isArray(result.data.items) ? result.data.items : [])
    } catch (error) {
      const message = error.message || t('actionFailed')
      notify('error', message)
      throw error
    }
  }

  async function loadMaterialSimilarityReviewData(item, clientMessageId, options) {
    const allowLatestFallback = options && options.allowLatestFallback
    const input = {
      materialMasterId: item.id,
      materialNo: item.materialNo,
      clientMessageId
    }
    logMaterialSimilarityDebug('load similarity review action input', {
      input,
      allowLatestFallback
    })
    const response = await executeAction(
      'get_material_master_similarity_review',
      item.id || null,
      input,
      query.parameters
    )
    const result = response.result || {}
    logMaterialSimilarityDebug('load similarity review action result', result)
    if (result.success !== false) {
      return result.data || {}
    }
    if (!allowLatestFallback) {
      throw new Error(resolveText(result.message, t('actionFailed'), context))
    }
    const fallbackResponse = await executeAction(
      'get_material_master_similarity_review',
      item.id || null,
      {
        materialMasterId: item.id,
        materialNo: item.materialNo
      },
      query.parameters
    )
    const fallbackResult = fallbackResponse.result || {}
    logMaterialSimilarityDebug('load latest similarity review fallback result', fallbackResult)
    if (fallbackResult.success === false) {
      throw new Error(resolveText(result.message, t('actionFailed'), context))
    }
    return fallbackResult.data || {}
  }

  async function readMaterialSimilarityMergeRequest(item, clientMessageId) {
    const data = await loadMaterialSimilarityReviewData(item, clientMessageId, { allowLatestFallback: true })
    const review = data.review || {}
    logMaterialSimilarityDebug('read similarity review data', {
      clientMessageId,
      review,
      recommendedCount: Array.isArray(data.recommendedCandidates) ? data.recommendedCandidates.length : null,
      sourceMaterial: data.sourceMaterial
    })
    if (review.status === 'completed') {
      const mergeRequest = buildMaterialSimilarityMergeRequestFromOutput(
        Object.assign({}, data, {
          clientMessageId: review.clientMessageId || clientMessageId,
          defaultMergeCandidates: true
        }),
        item
      )
      if (mergeRequest && mergeRequest.candidates.length) {
        return mergeRequest
      }
      throw new Error(t('aiFindSimilarMaterialsNoResult'))
    }
    if (review.status === 'failed') {
      throw new Error(review.errorMessage || t('aiFindSimilarMaterialsNoResult'))
    }
    return null
  }

  function openMaterialSimilarityMergeRequest(mergeRequest) {
    logMaterialSimilarityDebug('open merge request attempt', mergeRequest)
    if (!mergeRequest || !mergeRequest.candidates || !mergeRequest.candidates.length) {
      logMaterialSimilarityDebug('open merge request skipped', {
        hasRequest: Boolean(mergeRequest),
        candidateCount: mergeRequest && mergeRequest.candidates ? mergeRequest.candidates.length : null
      })
      return false
    }
    setActiveTab('materialMaster')
    setMaterialSimilarityMergeRequest(mergeRequest)
    const readyMessage = t('aiFindSimilarMaterialsReady')
    setNotice({ type: 'success', message: readyMessage })
    notify('success', readyMessage)
    return true
  }

  function scheduleMaterialSimilaritySubmitCheck(reason, delayMs) {
    const pendingKeys = Object.keys(materialSimilarityPendingRef.current || {})
    const timerKey = pendingKeys.length ? pendingKeys.join('|') : reason
    if (!timerKey || materialSimilaritySubmitCheckRef.current[timerKey]) {
      logMaterialSimilarityDebug('submit check not scheduled', {
        reason,
        timerKey,
        pendingKeys,
        alreadyScheduled: Boolean(timerKey && materialSimilaritySubmitCheckRef.current[timerKey])
      })
      return
    }
    logMaterialSimilarityDebug('submit check scheduled', {
      reason,
      delayMs,
      timerKey,
      pendingKeys
    })
    materialSimilaritySubmitCheckRef.current[timerKey] = setTimeout(async () => {
      delete materialSimilaritySubmitCheckRef.current[timerKey]
      try {
        const opened = await tryOpenPendingMaterialSimilarityReviews()
        logMaterialSimilarityDebug('submit check completed', {
          reason,
          timerKey,
          opened,
          pendingKeys: Object.keys(materialSimilarityPendingRef.current || {})
        })
      } catch (error) {
        logMaterialSimilarityDebug('submit check failed', {
          reason,
          timerKey,
          errorMessage: error.message || String(error)
        })
      }
    }, delayMs)
  }

  async function tryOpenPendingMaterialSimilarityReviews(clientMessageId = '') {
    const pending = materialSimilarityPendingRef.current || {}
    const keys = clientMessageId && pending[clientMessageId] ? [clientMessageId] : Object.keys(pending)
    logMaterialSimilarityDebug('try open pending similarity reviews', {
      requestedClientMessageId: clientMessageId,
      keys,
      pendingClientMessageIds: Object.keys(pending)
    })
    let opened = false
    for (const key of keys) {
      const request = pending[key]
      if (!request || !request.item) {
        continue
      }
      try {
        const mergeRequest = await readMaterialSimilarityMergeRequest(request.item, key)
        if (mergeRequest && openMaterialSimilarityMergeRequest(mergeRequest)) {
          delete materialSimilarityPendingRef.current[key]
          opened = true
        }
      } catch (error) {
        logMaterialSimilarityDebug('try open pending similarity review failed', {
          key,
          errorMessage: error.message || String(error)
        })
      }
    }
    return opened
  }

  async function findSimilarMaterialMastersWithAssistant(item) {
    if (!item || (!item.id && !item.materialNo)) {
      notify('error', t('actionFailed'))
      return
    }
    const targetId = item.id || item.materialNo
    const busyKey = `prepare_material_master_similarity_ai_chat_message:${targetId}`
    setMaintenanceBusy(busyKey)
    setNotice(null)
    let similarityClientMessageId = ''
    logMaterialSimilarityDebug('AI similar button clicked', {
      itemId: item.id,
      materialNo: item.materialNo,
      materialName: item.materialName
    })
    try {
      const preparedResponse = await executeAction(
        'prepare_material_master_similarity_ai_chat_message',
        item.id || null,
        {
          materialMasterId: item.id,
          materialNo: item.materialNo,
          topK: 10
        },
        query.parameters
      )
      const preparedResult = preparedResponse.result || {}
      if (preparedResult.success === false) {
        throw new Error(resolveText(preparedResult.message, t('actionFailed'), context))
      }
      const prepared = preparedResult.data || {}
      const payload = prepared.payload || {}
      similarityClientMessageId = payload.clientMessageId || ''
      logMaterialSimilarityDebug('prepared similarity chat message', {
        materialMasterId: prepared.materialMasterId,
        materialNo: prepared.materialNo,
        commandKey: prepared.commandKey,
        clientMessageId: payload.clientMessageId,
        state: payload.state
      })
      const commandResponse = await withTimeout(
        invokeClientCommand(prepared.commandKey || 'assistant.chat.send_message', payload),
        15000,
        t('aiFindSimilarMaterialsSendFailed')
      )
      const commandResult = commandResponse.result || {}
      logMaterialSimilarityDebug('assistant chat send result', commandResult)
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('actionFailed'))
      }
      const clientMessageId = payload.clientMessageId || commandResult.clientMessageId
      similarityClientMessageId = clientMessageId || similarityClientMessageId
      const dispatchedResponse = await executeAction(
        'mark_material_master_similarity_dispatched',
        item.id || null,
        {
          materialMasterId: item.id,
          materialNo: item.materialNo,
          clientMessageId,
          conversationId: commandResult.conversationId,
          threadId: commandResult.threadId
        },
        query.parameters
      )
      const dispatchedResult = dispatchedResponse.result || {}
      logMaterialSimilarityDebug('mark similarity dispatched result', dispatchedResult)
      if (dispatchedResult.success === false) {
        throw new Error(resolveText(dispatchedResult.message, t('actionFailed'), context))
      }
      const sentMessage = t('aiFindSimilarMaterialsSentToAssistant')
      setNotice({ type: 'success', message: sentMessage })
      notify('success', sentMessage)
      if (clientMessageId) {
        materialSimilarityPendingRef.current[clientMessageId] = {
          item,
          startedAt: Date.now()
        }
        logMaterialSimilarityDebug('registered pending similarity request', {
          clientMessageId,
          pendingClientMessageIds: Object.keys(materialSimilarityPendingRef.current || {}),
          item: {
            id: item.id,
            materialNo: item.materialNo,
            materialName: item.materialName
          }
        })
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      logMaterialSimilarityDebug('AI similar flow failed', {
        clientMessageId: similarityClientMessageId,
        message
      })
      if (similarityClientMessageId) {
        try {
          await executeAction(
            'mark_material_master_similarity_failed',
            item.id || null,
            {
              materialMasterId: item.id,
              materialNo: item.materialNo,
              clientMessageId: similarityClientMessageId,
              errorMessage: message
            },
            query.parameters
          )
        } catch (_markError) {
          // Keep the original ChatKit/polling error as the user-facing failure.
        }
      }
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function openRecommendedMaterialMerge(item) {
    if (!item || (!item.id && !item.materialNo)) {
      notify('error', t('actionFailed'))
      return
    }
    const itemKey = item.id || item.materialNo || ''
    setMaintenanceBusy(`get_material_master_similarity_review:${itemKey}`)
    try {
      const review = item.aiSimilarityReview || {}
      const mergeRequest = await readMaterialSimilarityMergeRequest(item, review.clientMessageId || '')
      if (mergeRequest && openMaterialSimilarityMergeRequest(mergeRequest)) {
        return
      }
      notify('error', t('aiFindSimilarMaterialsNoResult'))
    } catch (error) {
      notify('error', error.message || t('actionFailed'))
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function confirmMaterialMasterMerge(input, options?) {
    const fromTechnicalNotice = options && options.source === 'technicalNotice'
    if (fromTechnicalNotice) {
      setBusy('confirm_material_master_merge')
    } else {
      setMaintenanceBusy('confirm_material_master_merge')
    }
    setNotice(null)
    try {
      const response = await executeAction('confirm_material_master_merge', input.standardMaterialMasterId || null, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('materialMergeConfirmed'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        if (fromTechnicalNotice) {
          const noticeId = (options && options.noticeId) || activeTechnicalNoticeId
          if (noticeId) {
            await loadTechnicalNoticeDetail(query, noticeId, { loading: false })
          }
          if (technicalNoticeMatchDetail && options && options.lineId === technicalNoticeMatchDetail.lineId) {
            setTechnicalNoticeMatchDetail(null)
          }
        } else {
          setMaterialMergeGroup(result.data || null)
          await loadMaterialMasterData(query)
        }
      }
      return result.success !== false
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
      return false
    } finally {
      if (fromTechnicalNotice) {
        setBusy('')
      } else {
        setMaintenanceBusy('')
      }
    }
  }

  async function openMaterialMergeGroup(item) {
    if (!item) return
    setMaintenanceBusy(`get_material_master_merge_group:${item.id || item.materialNo || ''}`)
    try {
      const response = await executeAction(
        'get_material_master_merge_group',
        item.id || null,
        { materialMasterId: item.id, materialNo: item.materialNo },
        query.parameters
      )
      const result = response.result || {}
      if (result.success === false) {
        const message = resolveText(result.message, t('actionFailed'), context)
        notify('error', message)
        return
      }
      setMaterialMergeGroup(result.data || null)
    } catch (error) {
      const message = error.message || t('actionFailed')
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function unmergeMaterialMaster(mapping) {
    if (!mapping) return
    setMaintenanceBusy(`unmerge_material_master:${mapping.id || mapping.materialMasterId || ''}`)
    try {
      const response = await executeAction(
        'unmerge_material_master',
        mapping.id || null,
        { mappingId: mapping.id, materialMasterId: mapping.materialMasterId },
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('materialUnmerged'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        setMaterialMergeGroup(null)
        await loadMaterialMasterData(query)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  async function reindexMaterialMastersToKnowledgebase(payload) {
    const knowledgebaseIds = payload && Array.isArray(payload.knowledgebaseIds) ? payload.knowledgebaseIds.filter(Boolean) : []
    if (!knowledgebaseIds.length) {
      notify('error', t('knowledgebaseRequired'))
      return
    }
    setMaintenanceBusy('reindex_material_masters_to_knowledgebase')
    setNotice(null)
    try {
      const response = await executeAction(
        'reindex_material_masters_to_knowledgebase',
        null,
        { knowledgebaseIds },
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('indexDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        setMaterialMasterIndexResult(result.data || null)
        await loadMaterialMasterData(query)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setMaintenanceBusy('')
    }
  }

  function updateTechnicalNoticeMatchDraft(noticeId, key, value) {
    if (!noticeId) return
    setTechnicalNoticeMatchDrafts((current) =>
      Object.assign({}, current, {
        [noticeId]: Object.assign({}, current[noticeId] || {}, { [key]: value })
      })
    )
  }

  async function openTechnicalNoticeTab(notice) {
    if (!notice || !notice.id) {
      setActiveTechnicalNoticeId('')
      return
    }
    const noticeId = notice.id
    const detailData = await loadTechnicalNoticeDetail(query, noticeId)
    const selectedNotice =
      (detailData && detailData.meta && detailData.meta.selectedNotice) ||
      notice
    setTechnicalNoticeTabs((current) => {
      if (current.some((item) => item.id === noticeId)) {
        return current.map((item) => (item.id === noticeId ? Object.assign({}, item, selectedNotice) : item))
      }
      return current.concat([selectedNotice])
    })
    setActiveTechnicalNoticeId(noticeId)
  }

  async function openTechnicalNoticeTabById(noticeId) {
    if (!noticeId) {
      setActiveTechnicalNoticeId('')
      return
    }
    const detailData = await loadTechnicalNoticeDetail(query, noticeId)
    const selectedNotice = detailData && detailData.meta && detailData.meta.selectedNotice
    if (selectedNotice) {
      setTechnicalNoticeTabs((current) => {
        if (current.some((item) => item.id === noticeId)) {
          return current.map((item) => (item.id === noticeId ? Object.assign({}, item, selectedNotice) : item))
        }
        return current.concat([selectedNotice])
      })
      setActiveTechnicalNoticeId(noticeId)
    }
  }

  function activateTechnicalNoticeTab(noticeId) {
    setActiveTechnicalNoticeId(noticeId || '')
  }

  function closeTechnicalNoticeTab(noticeId) {
    if (!noticeId) return
    setTechnicalNoticeTabs((current) => {
      const next = current.filter((item) => item.id !== noticeId)
      if (activeTechnicalNoticeId === noticeId) {
        setActiveTechnicalNoticeId(next.length ? next[next.length - 1].id : '')
      }
      return next
    })
    setTechnicalNoticeTabData((current) => {
      const next = Object.assign({}, current)
      delete next[noticeId]
      return next
    })
  }

  async function matchTechnicalNoticeMaterials(notice) {
    const noticeId =
      (notice && notice.id) ||
      activeTechnicalNoticeId
    if (!noticeId) {
      notify('error', t('technicalNoticeSelectHint'))
      return
    }
    setBusy('match_technical_notice_materials')
    setNotice(null)
    try {
      const currentMatchData = (technicalNoticeTabData && technicalNoticeTabData[noticeId]) || technicalNoticeData
      const knowledgebaseOptions = getKnowledgebaseOptions(currentMatchData)
      const draft = technicalNoticeMatchDrafts[noticeId] || {}
      const retrievalProvider = draft.retrievalProvider || 'dual'
      const knowledgebaseId = draft.knowledgebaseId || ((knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || '')
      const useKnowledgebase = retrievalProvider === 'knowledgebase' || retrievalProvider === 'dual' || retrievalProvider === 'multi'
      const response = await executeAction(
        'match_technical_notice_materials',
        noticeId,
        {
          noticeId,
          retrievalProvider,
          topK: Number(draft.topK) || 5,
          scoreThreshold: draft.scoreThreshold === '' ? undefined : Number(draft.scoreThreshold),
          knowledgebaseIds: useKnowledgebase && knowledgebaseId ? [knowledgebaseId] : undefined
        },
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('matchDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        await loadTechnicalNoticeDetail(query, noticeId)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function findTechnicalNoticeOriginalBom(notice) {
    const noticeId =
      (notice && notice.id) ||
      activeTechnicalNoticeId
    if (!noticeId) {
      notify('error', t('technicalNoticeSelectHint'))
      return
    }
    const busyKey = `prepare_technical_notice_original_bom_ai_chat_message:${noticeId}`
    setBusy(busyKey)
    setNotice(null)
    try {
      const preparedResponse = await executeAction(
        'prepare_technical_notice_original_bom_ai_chat_message',
        noticeId,
        { noticeId },
        query.parameters
      )
      const preparedResult = preparedResponse.result || {}
      if (preparedResult.success === false) {
        throw new Error(resolveText(preparedResult.message, t('actionFailed'), context))
      }
      const prepared = preparedResult.data || {}
      const payload = prepared.payload || {}
      const commandResponse = await withTimeout(
        invokeClientCommand(prepared.commandKey || 'assistant.chat.send_message', payload),
        15000,
        t('aiFindOriginalBomSendFailed')
      )
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('actionFailed'))
      }
      const message = t('aiFindOriginalBomSentToAssistant')
      setNotice({ type: 'success', message })
      notify('success', message)
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function reviewTechnicalNoticeLine(input) {
    const lineId = input && input.lineId
    if (!lineId) return
    setBusy(`review_technical_notice_line:${lineId}`)
    setNotice(null)
    try {
      const response = await executeAction('review_technical_notice_line', lineId, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('technicalNoticeLineReviewed'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success !== false) {
        await loadTechnicalNoticeDetail(query, activeTechnicalNoticeId)
      }
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  async function openTechnicalNoticeMaterialMatchDetail(line) {
    const lineId = line && line.id
    if (!lineId) return
    setTechnicalNoticeMatchDetailBusy(true)
    try {
      const response = await executeAction(
        'get_technical_notice_material_match_detail',
        lineId,
        { lineId },
        query.parameters
      )
      const result = response.result || {}
      if (result.success === false) {
        throw new Error(resolveText(result.message, t('actionFailed'), context))
      }
      setTechnicalNoticeMatchDetail(result.data || null)
    } catch (error) {
      notify('error', error.message || t('actionFailed'))
    } finally {
      setTechnicalNoticeMatchDetailBusy(false)
    }
  }

  function closeTechnicalNoticeMaterialMatchDetail() {
    setTechnicalNoticeMatchDetail(null)
  }

  function selectTechnicalNoticeMaterialCandidate(lineId, candidate) {
    if (!lineId || !candidate) return
    setDrafts((current) =>
      Object.assign({}, current, {
        [lineId]: Object.assign({}, current[lineId] || {}, {
          matchedMaterialMasterId: candidate.materialMasterId || '',
          finalTargetMaterialNo: candidate.materialNo || '',
          finalTargetMaterialName: candidate.materialName || '',
          finalUnit: candidate.unit || ''
        })
      })
    )
    setTechnicalNoticeMatchDetail((current) =>
      current && current.lineId === lineId
        ? Object.assign({}, current, {
            selectedCandidate: candidate
          })
        : current
    )
  }

  function getContractOptions(source) {
    const meta = (source && source.meta) || {}
    return Array.isArray(meta.contractOptions) ? meta.contractOptions : []
  }

  function getKnowledgebaseOptions(source) {
    const meta = (source && source.meta) || {}
    return Array.isArray(meta.knowledgebaseOptions) ? meta.knowledgebaseOptions : []
  }

  function getReferencePackageOptions(source) {
    const meta = (source && source.meta) || {}
    return Array.isArray(meta.referencePackageOptions) ? meta.referencePackageOptions : []
  }

  function findReferencePackageOption(source, packageId) {
    return getReferencePackageOptions(source).find((item) => item && item.id === packageId) || null
  }

  function findContractOption(source, contractId) {
    return getContractOptions(source).find((item) => item && item.id === contractId) || null
  }

  function findContractOptionByContractNo(source, contractNo) {
    if (!contractNo) return null
    return getContractOptions(source).find((item) => item && item.contractNo === contractNo) || null
  }

  function normalizeMatchDraftDefaults(current, source) {
    const contractOptions = getContractOptions(source)
    const knowledgebaseOptions = getKnowledgebaseOptions(source)
    const selectedContractNo = source && source.summary && source.summary.contractNo
    const selectedContract = findContractOptionByContractNo(source, selectedContractNo)
    const currentContract = findContractOption(source, current.contractId)
    const contractId = (selectedContract && selectedContract.id) || (currentContract && currentContract.id) || (contractOptions[0] && contractOptions[0].id) || ''
    const knowledgebaseId = current.knowledgebaseId || (knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || ''
    const contract = findContractOption(source, contractId)
    return Object.assign({}, current, {
      contractId,
      knowledgebaseId,
      productsJson: contract ? formatProductsPreview(contract.products) : current.productsJson || ''
    })
  }

  function formatProductsPreview(products) {
    if (!Array.isArray(products) || !products.length) {
      return ''
    }
    return JSON.stringify(products, null, 2)
  }

  function updateMatchDraft(key, value) {
    setMatchDraft((current) => Object.assign({}, current, { [key]: value }))
  }

  function selectMatchContract(contractId) {
    const option = findContractOption(matchData, contractId)
    setMatchDraft((current) =>
      Object.assign({}, current, {
        contractId,
        productsJson: option ? formatProductsPreview(option.products) : ''
      })
    )
    const nextQuery = withQueryParameters(query, {
      runId: undefined,
      contractNo: option && option.contractNo
    })
    setQuery(nextQuery)
    void loadMatchData(nextQuery, option && option.contractNo)
  }

  function parseMatchDraft() {
    const contractOptions = getContractOptions(matchData)
    const contractId = matchDraft.contractId || (contractOptions[0] && contractOptions[0].id) || ''
    if (!contractId) {
      throw new Error(t('contractRequired'))
    }
    const knowledgebaseOptions = getKnowledgebaseOptions(matchData)
    const knowledgebaseId = matchDraft.knowledgebaseId || (knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || ''
    const retrievalProvider = matchDraft.retrievalProvider || 'multi'
    const useKnowledgebase = usesKnowledgebaseRecall(retrievalProvider)
    return {
      contractId,
      retrievalProvider,
      knowledgebaseIds: useKnowledgebase && knowledgebaseId ? [knowledgebaseId] : undefined,
      topK: Number(matchDraft.topK) || 5,
      persist: true
    }
  }

  async function runContractMatch() {
    let input
    try {
      input = parseMatchDraft()
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('contractRequired') })
      return
    }
    setBusy('match_contract_products:match')
    setNotice(null)
    try {
      const response = await executeAction('match_contract_products', null, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('matchDone'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        setNotice({ type: 'error', message })
      }
      const option = findContractOption(matchData, input.contractId)
      const nextQuery = withQueryParameters(query, {
        runId: undefined,
        contractNo: option && option.contractNo
      })
      setQuery(nextQuery)
      await loadMatchData(nextQuery, option && option.contractNo)
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function indexKnowledgebase() {
    const knowledgebaseOptions = getKnowledgebaseOptions(matchData)
    const knowledgebaseId = matchDraft.knowledgebaseId || (knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || ''
    if (!knowledgebaseId) {
      setNotice({ type: 'error', message: t('knowledgebaseRequired') })
      return
    }
    setBusy('index_imported_boms_to_knowledgebase:match')
    setNotice(null)
    try {
      const response = await executeAction(
        'index_imported_boms_to_knowledgebase',
        null,
        {
          knowledgebaseId,
          limit: 200,
          chunkMode: 'root'
        },
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('indexDone'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        setNotice({ type: 'error', message })
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function generateContractPbom(input) {
    const contractId = input && input.contractId
    const runId = input && input.runId
    setBusy('generate_contract_pbom:process')
    setNotice(null)
    try {
      const response = await executeAction('generate_contract_pbom', null, input || {}, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('pbomGenerated'), context)
      notify(result.success === false ? 'error' : 'success', message)
      if (result.success === false) {
        setNotice({ type: 'error', message })
      }
      await loadProcessData(query, contractId || (result.data && result.data.contractId), runId || (result.data && result.data.runId))
    } catch (error) {
      const message = error.message || t('actionFailed')
      setNotice({ type: 'error', message })
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  function selectProcessContract(contractId) {
    const option = ((processData && processData.meta && processData.meta.contractOptions) || []).find((item) => item && item.id === contractId)
    const nextQuery = withQueryParameters(query, {
      viewMode: 'process',
      contractId,
      contractNo: undefined,
      runId: undefined
    })
    setQuery(nextQuery)
    void loadProcessData(nextQuery, contractId)
    if (option && option.contractNo) {
      void loadMatchData(withQueryParameters(query, { contractNo: option.contractNo, runId: undefined }))
    }
  }

  function buildProcessProductProfilePreviewRow(card) {
    const meta = (processData && processData.meta) || {}
    const binding = meta.productProfileBinding || {}
    const options = meta.productProfileOptions || []
    const boundId = binding.boundProductProfileId
    const boundKey = binding.boundProductProfileKey
    const boundRootId = binding.boundProductProfileRootId
    const profile =
      binding.productProfile ||
      options.find(
        (item) =>
          (boundId && item.id === boundId) ||
          (boundKey && item.profileKey === boundKey) ||
          (boundRootId && item.rootId === boundRootId)
      ) ||
      null
    if (!profile) {
      return null
    }
    const itemNumber = profile.itemNumber || profile.rootId || profile.productCode || profile.profileKey || profile.id
    return {
      id: profile.rootId || profile.id || (card && card.id),
      itemNumber,
      name: profile.title || itemNumber || (card && card.title),
      version: profile.version,
      isManualProfile: profile.profileSource === 'manual' || !profile.rootId,
      importedAt: profile.updatedAt || profile.profiledAt,
      productProfile: profile
    }
  }

  async function openProcessCard(card) {
    if (!card) return
    const stage = card.stage
    if (stage === 'profile') {
      const profilePreviewRow = buildProcessProductProfilePreviewRow(card)
      if (profilePreviewRow) {
        setProductProfilePreview(profilePreviewRow)
      } else {
        setProcessCardDetail(card)
      }
      return
    }
    if (stage === 'contract') {
      setActiveTab('contracts')
      if (card.contractId) {
        setSelectedContractId(card.contractId)
      }
      await loadContractData(query, card.contractNo || '', 1)
      return
    }
    if (stage === 'recall') {
      setActiveTab('matches')
      const nextQuery = withQueryParameters(query, {
        contractNo: card.contractNo || (processData.summary && processData.summary.contractNo),
        runId: card.runId || (processData.summary && processData.summary.runId)
      })
      setQuery(nextQuery)
      await loadMatchData(nextQuery, card.contractNo || (processData.summary && processData.summary.contractNo))
      return
    }
    if (stage === 'difference') {
      setActiveTab('matches')
      const contractNo = card.contractNo || (processData.summary && processData.summary.contractNo)
      const runId = card.runId || (processData.summary && processData.summary.runId)
      const nextQuery = withQueryParameters(query, { contractNo, runId })
      setQuery(nextQuery)
      await loadMatchData(nextQuery, contractNo)
      if (card.matchId && card.candidateKey) {
        await openCandidateDetail(
          {
            id: card.matchId,
            runId,
            lineNo: card.lineNo
          },
          {
            rank: card.candidateRank,
            candidateKey: card.candidateKey
          }
        )
        return
      }
      setProcessCardDetail(card)
      return
    }
    setProcessCardDetail(card)
  }

  function searchContracts() {
    loadContractData(query, contractSearch, 1)
  }

  function resetContractSearch() {
    setContractSearch('')
    loadContractData(query, '', 1)
  }

  function changeContractPage(page) {
    const summary = (contractData && contractData.summary) || {}
    loadContractData(query, contractSearch, page, summary.pageSize || 20)
  }

  function changeContractPageSize(pageSize) {
    loadContractData(query, contractSearch, 1, Number(pageSize) || 20)
  }

  async function openSourceDocument(contract, sourceDocument, index) {
    if (!contract || !sourceDocument || !hasSourceDocumentFileRef(sourceDocument)) {
      return
    }
    const busyKey = sourceDocumentBusyKey(contract, sourceDocument, index)
    setBusy(busyKey)
    setNotice(null)
    try {
      const response = await executeAction(
        'resolve_source_document_file',
        contract.id || null,
        {
          contractId: contract.id,
          contractNo: contract.contractNo,
          sourceDocument: normalizeSourceDocumentPayload(sourceDocument)
        },
        query.parameters
      )
      const result = response.result || {}
      if (result.success === false) {
        throw new Error(resolveText(result.message, t('sourceDocumentOpenFailed'), context))
      }
      const file = (result.data && (result.data.file || result.data)) || null
      if (!file || !(file.url || file.previewUrl)) {
        throw new Error(t('sourceDocumentOpenFailed'))
      }

      const commandResponse = await invokeClientCommand('workbench.file.open', withSourceDocumentAnchor(file, sourceDocument))
      const commandResult = commandResponse.result || {}
      if (commandResult.success === false) {
        throw new Error(commandResult.message || t('sourceDocumentOpenFailed'))
      }
    } catch (error) {
      const message = error.message || t('sourceDocumentOpenFailed')
      notify('error', message)
    } finally {
      setBusy('')
    }
  }

  function withSourceDocumentAnchor(file, sourceDocument) {
    const page = normalizeSourceDocumentPage(sourceDocument && sourceDocument.page)
    const extension = String(file.name || sourceDocument?.name || '').split('.').pop()?.toLowerCase()
    const mimeType = String(file.mimeType || sourceDocument?.mimeType || '').toLowerCase()
    if (!page || (extension !== 'pdf' && mimeType !== 'application/pdf')) {
      return file
    }
    const previewUrl = appendPdfPageAnchor(file.previewUrl || file.url, page)
    const url = appendPdfPageAnchor(file.url, page)
    return Object.assign({}, file, {
      page,
      sourceLocation: sourceDocument?.sourceLocation,
      evidenceText: sourceDocument?.evidenceText,
      url,
      previewUrl
    })
  }

  function normalizeSourceDocumentPage(page) {
    if (page === undefined || page === null || page === '') {
      return null
    }
    const match = String(page).match(/\d+/)
    if (!match) {
      return null
    }
    const value = Number(match[0])
    return Number.isFinite(value) && value > 0 ? value : null
  }

  function appendPdfPageAnchor(url, page) {
    if (!url || !page) {
      return url
    }
    return `${String(url).split('#')[0]}#page=${page}`
  }

  function updateDraft(id, key, value) {
    setDrafts((current) =>
      Object.assign({}, current, {
        [id]: Object.assign({}, current[id] || {}, { [key]: value })
      })
    )
  }

  const summary = data.summary || {}
  const workOrder = summary.workOrder || data.item
  const items = data.items || []
  const stats = summary.stats || { total: 0, pending: 0, confirmed: 0, modified: 0, rejected: 0 }
  const warnings = summary.warnings || []
  const isEmpty = summary.mode === 'empty' || !workOrder
  const t = createTranslator(context)

  if (!context) {
    return h(
      'div',
      { className: 'xui-app bom-root' },
      h('div', { className: 'xui-notice' }, createTranslator({ locale: navigator.language })('initializing'))
    )
  }

  return h(
    React.Fragment,
    null,
    h(
    'div',
    { className: 'xui-app bom-root' },
    h(
      'nav',
      { className: 'bom-tabs-bar', 'aria-label': t('pluginNavigation') },
      h(
        'div',
        { className: 'bom-tabs', role: 'tablist' },
        getTabSpecs(viewVariant, t).map(([tab, label]) =>
          h(
            'button',
            {
              key: tab,
              type: 'button',
              role: 'tab',
              'aria-selected': activeTab === tab,
              className: activeTab === tab ? 'bom-tab active' : 'bom-tab',
              onClick: () => setActiveTab(tab)
            },
            label
          )
        )
      )
    ),
    h(
      'div',
      {
        className:
          activeTab === 'process' ||
          activeTab === 'contracts' ||
          activeTab === 'matches' ||
          activeTab === 'technicalNotices' ||
          activeTab === 'materialMaster'
            ? 'bom-page-head bom-page-head-hidden'
            : 'bom-page-head'
      },
      activeTab === 'process' ||
        activeTab === 'contracts' ||
        activeTab === 'matches' ||
        activeTab === 'technicalNotices' ||
        activeTab === 'materialMaster'
        ? null
        : h(
            'div',
            null,
            h(
              'div',
              { className: 'bom-title' },
              activeTab === 'productProfiles'
                ? t('productProfileTitle')
              : activeTab === 'materialMaster'
                ? t('materialMasterTitle')
              : activeTab === 'technicalNotices'
                ? t('technicalNoticeTitle')
              : activeTab === 'matches'
                ? t('matchTitle')
              : mode === 'analysis'
                ? t('analysisTitle')
                : t('reviewTitle')
            ),
            activeTab === 'productProfiles'
              ? h('div', { className: 'bom-subtitle' }, t('productProfileSubtitle'))
              : activeTab === 'materialMaster'
              ? h('div', { className: 'bom-subtitle' }, t('materialMasterSubtitle'))
              : activeTab === 'technicalNotices'
              ? h('div', { className: 'bom-subtitle' }, t('technicalNoticeSubtitle'))
              : h(
                  'div',
                  { className: 'bom-subtitle' },
                  activeTab === 'matches'
                    ? t('matchSubtitle')
                  : mode === 'analysis'
                    ? t('analysisSubtitle')
                    : t('reviewSubtitle')
                )
          ),
      activeTab === 'review'
        ? h(
            'div',
            { className: 'bom-head-actions' },
            mode === 'analysis'
              ? h(
                  'button',
                  {
                    className: 'xui-button',
                    onClick: () => {
                      setNotice({ type: 'info', message: t('reuploadPlaceholder') })
                      notify('info', t('reuploadPlaceholder'))
                    }
                  },
                  t('reupload')
                )
              : h(
                  'button',
                  {
                    className: 'xui-button',
                    onClick: () => setMode('analysis')
                  },
                  t('backToAnalysis')
                ),
            mode === 'analysis'
              ? h(
                  'button',
                  {
                    className: 'xui-button xui-button-primary bom-blue',
                    onClick: () => setMode('review'),
                    disabled: isEmpty
                  },
                  t('enterReview')
                )
              : h(
                  'button',
                  {
                    className: 'xui-button xui-button-primary bom-green',
                    onClick: () => workOrder && runAction('submit_review', null, { workOrderId: workOrder.id }),
                    disabled: isEmpty || busy === 'submit_review:workOrder'
                  },
                  busy === 'submit_review:workOrder' ? t('submitting') : t('submitReview')
            )
          )
        : null
    ),
    activeTab === 'review' && loading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'productProfiles' && maintenanceLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'materialMaster' && materialMasterLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'technicalNotices' && technicalNoticeLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'process' && processLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'contracts' && contractLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'matches' && matchLoading && h('div', { className: 'xui-notice' }, t('loadingData')),
    activeTab === 'process'
      ? h(ProcessFlowView, {
          data: processData,
          busy,
          t,
          onSelectContract: selectProcessContract,
          onGenerate: generateContractPbom,
          onOpenCard: openProcessCard,
          onOpenContracts: () => setActiveTab('contracts'),
          onOpenMatches: () => setActiveTab('matches')
        })
    : activeTab === 'productProfiles'
        ? h(ProductProfileView, {
            data: maintenanceData,
            busy: maintenanceBusy,
            t,
            onAddManualProfile: openManualProfileDialog,
            onEditManualProfile: openEditManualProfileDialog,
            onDeleteManualProfile: deleteManualProductProfile,
            onPreviewProfile: setProductProfilePreview,
            confirmingAction
          })
      : activeTab === 'materialMaster'
        ? h(MaterialMasterView, {
            data: materialMasterData,
            busy: maintenanceBusy,
            t,
            onSave: saveMaterialMaster,
            onToggle: toggleMaterialMaster,
            onSearch: searchMaterialMaster,
            onPage: changeMaterialMasterPage,
            onSearchStandardMaterials: searchStandardMaterialMasters,
            onFindSimilarMaterials: findSimilarMaterialMastersWithAssistant,
            onOpenRecommendedMerge: openRecommendedMaterialMerge,
            onConfirmMerge: confirmMaterialMasterMerge,
            onOpenMergeGroup: openMaterialMergeGroup,
            onCloseMergeGroup: () => setMaterialMergeGroup(null),
            onUnmerge: unmergeMaterialMaster,
            onReindexKnowledgebase: reindexMaterialMastersToKnowledgebase,
            indexResult: materialMasterIndexResult,
            mergeGroup: materialMergeGroup,
            similarityMergeRequest: materialSimilarityMergeRequest,
            onSimilarityMergeRequestHandled: () => setMaterialSimilarityMergeRequest(null)
          })
      : activeTab === 'technicalNotices'
        ? h(TechnicalNoticeView, {
            data: technicalNoticeData,
            openTabs: technicalNoticeTabs,
            activeNoticeId: activeTechnicalNoticeId,
            tabDataById: technicalNoticeTabData,
            matchDrafts: technicalNoticeMatchDrafts,
            matchDetail: technicalNoticeMatchDetail,
            matchDetailBusy: technicalNoticeMatchDetailBusy,
            busy,
            t,
            onOpenNotice: openTechnicalNoticeTab,
            onActivateNotice: activateTechnicalNoticeTab,
            onCloseNotice: closeTechnicalNoticeTab,
            onMatchMaterials: matchTechnicalNoticeMaterials,
            onUpdateMatchDraft: updateTechnicalNoticeMatchDraft,
            onOpenMatchDetail: openTechnicalNoticeMaterialMatchDetail,
            onCloseMatchDetail: closeTechnicalNoticeMaterialMatchDetail,
            onSelectMatchCandidate: selectTechnicalNoticeMaterialCandidate,
            onFindOriginalBom: findTechnicalNoticeOriginalBom,
            onReviewLine: reviewTechnicalNoticeLine,
            onConfirmMaterialMerge: confirmMaterialMasterMerge,
            onSearchStandardMaterials: searchStandardMaterialMasters
          })
      : activeTab === 'contracts'
        ? h(ContractDataView, {
            data: contractData,
            search: contractSearch,
            selectedContractId,
            loading: contractLoading,
            t,
            onSearchChange: setContractSearch,
            onSearch: searchContracts,
            onReset: resetContractSearch,
            onPage: changeContractPage,
            onPageSize: changeContractPageSize,
            onSelect: setSelectedContractId,
            runAction: runContractAction,
            reparseContract: openReparseContractDialog,
            reparseDialog,
            referencePackageOptions: getReferencePackageOptions(contractData),
            updateReparseDialog,
            closeReparseContractDialog,
            submitReparseContractDialog,
            deleteContract,
            deleteProductLine: deleteContractProductLine,
            confirmingAction,
            openSourceDocument,
            busy
          })
      : activeTab === 'matches'
        ? h(MatchView, {
            data: matchData,
            busy,
            draft: matchDraft,
            t,
            runAction: runMatchAction,
            updateDraft: updateMatchDraft,
            onSelectContract: selectMatchContract,
            onRunMatch: runContractMatch,
            onIndexKnowledgebase: indexKnowledgebase,
            onOpenCandidate: openCandidateDetail,
            onOpenAgentReview: setAgentReviewDetail,
            onAiReview: reviewMatchWithAssistant
          })
      : isEmpty
        ? h(EmptyState, { recentWorkOrders: summary.recentWorkOrders || [], t })
        : mode === 'analysis'
          ? h(AnalysisView, { workOrder, items, t, onReview: () => setMode('review') })
          : h(ReviewView, {
              workOrder,
              items,
              stats,
              warnings,
              drafts,
              busy,
              t,
              updateDraft,
              runAction,
              onCommit: () => runAction('commit_bom', null, { workOrderId: workOrder.id })
            })
    ),
    candidateDetail || candidateDetailLoading
      ? h(CandidateDetailDrawer, {
          detail: candidateDetail,
          loading: candidateDetailLoading,
          t,
          onClose: () => setCandidateDetail(null),
          onAccept: acceptCandidateFromDetail
        })
      : null,
    productProfilePreview
      ? h(ProductProfilePreviewDialog, {
          row: productProfilePreview,
          t,
          onClose: () => setProductProfilePreview(null)
        })
      : null,
    manualProfileDialog
      ? h(ProductProfileManualDialog, {
          dialog: manualProfileDialog,
          busy: maintenanceBusy === 'upsert_manual_product_profile:manual',
          t,
          onChange: updateManualProfileDialog,
          onSubmit: submitManualProfileDialog,
          onClose: closeManualProfileDialog
        })
      : null,
    agentReviewDetail
      ? h(AgentReviewDrawer, {
          row: agentReviewDetail,
          t,
          onClose: () => setAgentReviewDetail(null)
        })
      : null,
    processCardDetail
      ? h(ProcessCardDetailDialog, {
          card: processCardDetail,
          t,
          onClose: () => setProcessCardDetail(null)
        })
      : null
  )
}

function ProcessCardDetailDialog(props) {
  const card = props.card || {}
  const t = props.t
  const fields = card.fields || []
  const badges = card.badges || []
  const warnings = card.warnings || []
  return h(
    'div',
    { className: 'bom-detail-overlay bom-process-detail-overlay' },
    h('div', { className: 'bom-detail-backdrop', onClick: props.onClose }),
    h(
      'section',
      {
        className: 'bom-detail-drawer bom-process-detail-dialog',
        role: 'dialog',
        'aria-modal': 'true'
      },
      h(
        'div',
        { className: 'bom-detail-head' },
        h(
          'div',
          null,
          h('div', { className: 'bom-card-title' }, card.title || t('processCardDetail')),
          h('div', { className: 'bom-muted' }, [card.entity, card.subtitle].filter(Boolean).join(' / ') || '-')
        ),
        h('button', { className: 'xui-button', onClick: props.onClose }, t('closeDetail'))
      ),
      h(
        'div',
        { className: 'bom-detail-body bom-process-detail-body' },
        h(
          'section',
          { className: 'bom-card' },
          h('div', { className: 'bom-card-title' }, t('processCardOverview')),
          h(
            'div',
            { className: 'bom-fields bom-process-detail-fields' },
            field(t('status'), valueOrDash(card.statusLabel || card.status)),
            field('entity', valueOrDash(card.entity)),
            field('stage', valueOrDash(card.stage)),
            field('lineNo', valueOrDash(card.lineNo)),
            field('contractId', valueOrDash(card.contractId)),
            field('runId', valueOrDash(card.runId)),
            field('rootId', valueOrDash(card.rootId)),
            field('sourceMatchId', valueOrDash(card.matchId))
          )
        ),
        fields.length
          ? h(
              'section',
              { className: 'bom-card' },
              h('div', { className: 'bom-card-title' }, t('processCardRelations')),
              h(
                'div',
                { className: 'bom-fields bom-process-detail-fields' },
                fields.map((item, index) => field(item.label || `field-${index + 1}`, valueOrDash(item.value)))
              )
            )
          : null,
        badges.length
          ? h(
              'section',
              { className: 'bom-card' },
              h('div', { className: 'bom-card-title' }, t('processCardEntities')),
              h(
                'div',
                { className: 'bom-chip-list bom-process-detail-chips' },
                badges.map((badge) => h('span', { key: badge, className: 'bom-chip bom-chip-muted' }, badge))
              )
            )
          : null,
        warnings.length
          ? h(
              'section',
              { className: 'bom-card' },
              h('div', { className: 'bom-card-title' }, t('warnings')),
              h(
                'ul',
                { className: 'bom-error-list bom-process-detail-warning-list' },
                warnings.map((warning, index) => h('li', { key: index }, warning))
              )
            )
          : null
      )
    )
  )
}

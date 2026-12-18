import { React, h } from '../../bom-review/src/vendor'
import {
  request,
  reportResize,
  executeAction,
  invokeClientCommand,
  withTimeout,
  notify,
  createTranslator,
  buildQuery,
  usesKnowledgebaseRecall,
  isObject
} from '../../bom-review/src/runtime'
import { TechnicalNoticeView } from '../../bom-review/src/views/technical-notices'
import * as fmt from '../../bom-review/src/common/formatters'
import { bomArtifactName } from '../../../artifact-names'

const { resolveText } = fmt

const TECHNICAL_NOTICE_TOOL_NAMES = [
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
]

export function TechnicalNoticeApp() {
  const [context, setContext] = React.useState(null)
  const [query, setQuery] = React.useState({ page: 1, pageSize: 50, parameters: {} })
  const [technicalNoticeData, setTechnicalNoticeData] = React.useState({ items: [], summary: {}, meta: {} })
  const [technicalNoticeTabs, setTechnicalNoticeTabs] = React.useState([])
  const [activeTechnicalNoticeId, setActiveTechnicalNoticeId] = React.useState('')
  const [technicalNoticeTabData, setTechnicalNoticeTabData] = React.useState({})
  const [technicalNoticeMatchDrafts, setTechnicalNoticeMatchDrafts] = React.useState({})
  const [technicalNoticeMatchDetail, setTechnicalNoticeMatchDetail] = React.useState(null)
  const [technicalNoticeMatchDetailBusy, setTechnicalNoticeMatchDetailBusy] = React.useState(false)
  const [lineDrafts, setLineDrafts] = React.useState({})
  const [loading, setLoading] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const t = createTranslator(context)

  const setNotice = React.useCallback((nextNotice) => {
    if (!nextNotice || !nextNotice.message) {
      return
    }
    const level = nextNotice.type === 'error' ? 'error' : nextNotice.type === 'success' ? 'success' : 'info'
    notify(level, nextNotice.message)
  }, [])

  window.__bomAppSetContext = setContext
  window.__bomAppHandleHostEvent = (event) => {
    void handleHostEvent(event)
  }

  React.useEffect(() => {
    if (!context) return
    const nextQuery = buildQuery(context)
    setQuery(nextQuery)
    loadTechnicalNoticeData(nextQuery)
  }, [context])

  React.useEffect(() => {
    reportResize()
  }, [
    technicalNoticeData,
    technicalNoticeTabs,
    activeTechnicalNoticeId,
    technicalNoticeTabData,
    technicalNoticeMatchDrafts,
    technicalNoticeMatchDetail,
    loading,
    busy
  ])

  function getEventOutput(event) {
    const data = (event && event.data) || {}
    return isObject(data.output) ? data.output : data
  }

  async function handleHostEvent(event) {
    if (!context || !event || event.type !== 'assistant.tool.completed') {
      return
    }
    if (!TECHNICAL_NOTICE_TOOL_NAMES.includes(event.toolName)) {
      return
    }
    const output = getEventOutput(event)
    await loadTechnicalNoticeData(query)
    if (output.noticeId) {
      await openTechnicalNoticeTabById(output.noticeId)
    } else if (activeTechnicalNoticeId) {
      await loadTechnicalNoticeDetail(query, activeTechnicalNoticeId)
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
    setLoading(true)
    try {
      const response = await request('requestData', { query: noticeQuery })
      setTechnicalNoticeData(response.data || { items: [], summary: {}, meta: {} })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || createTranslator(context)('loadFailed') })
    } finally {
      setLoading(false)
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
      setLoading(true)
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
        setLoading(false)
      }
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
    const selectedNotice = (detailData && detailData.meta && detailData.meta.selectedNotice) || notice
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
    const noticeId = (notice && notice.id) || activeTechnicalNoticeId
    if (!noticeId) {
      notify('error', t('technicalNoticeSelectHint'))
      return
    }
    setBusy('match_technical_notice_materials')
    try {
      const currentMatchData = (technicalNoticeTabData && technicalNoticeTabData[noticeId]) || technicalNoticeData
      const knowledgebaseOptions = getKnowledgebaseOptions(currentMatchData)
      const draft = technicalNoticeMatchDrafts[noticeId] || {}
      const retrievalProvider = draft.retrievalProvider || 'dual'
      const knowledgebaseId = draft.knowledgebaseId || ((knowledgebaseOptions[0] && knowledgebaseOptions[0].id) || '')
      const response = await executeAction(
        'match_technical_notice_materials',
        noticeId,
        {
          noticeId,
          retrievalProvider,
          topK: Number(draft.topK) || 5,
          scoreThreshold: draft.scoreThreshold === '' ? undefined : Number(draft.scoreThreshold),
          knowledgebaseIds: usesKnowledgebaseRecall(retrievalProvider) && knowledgebaseId ? [knowledgebaseId] : undefined
        },
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('matchDone'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      if (result.success !== false) {
        await loadTechnicalNoticeDetail(query, noticeId)
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function findTechnicalNoticeOriginalBom(notice) {
    const noticeId = (notice && notice.id) || activeTechnicalNoticeId
    if (!noticeId) {
      notify('error', t('technicalNoticeSelectHint'))
      return
    }
    const busyKey = `prepare_technical_notice_original_bom_ai_chat_message:${noticeId}`
    setBusy(busyKey)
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
      setNotice({ type: 'success', message: t('aiFindOriginalBomSentToAssistant') })
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
    } finally {
      setBusy('')
    }
  }

  async function reviewTechnicalNoticeLine(input) {
    const lineId = input && input.lineId
    if (!lineId) return
    setBusy(`review_technical_notice_line:${lineId}`)
    try {
      const response = await executeAction('review_technical_notice_line', lineId, input, query.parameters)
      const result = response.result || {}
      const message = resolveText(result.message, t('technicalNoticeLineReviewed'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      if (result.success !== false) {
        await loadTechnicalNoticeDetail(query, activeTechnicalNoticeId)
      }
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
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
    setLineDrafts((current) =>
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

  async function confirmMaterialMasterMerge(input, options?) {
    setBusy('confirm_material_master_merge')
    try {
      const response = await executeAction(
        'confirm_material_master_merge',
        input.standardMaterialMasterId || null,
        input,
        query.parameters
      )
      const result = response.result || {}
      const message = resolveText(result.message, t('materialMergeConfirmed'), context)
      setNotice({ type: result.success === false ? 'error' : 'success', message })
      if (result.success !== false) {
        const noticeId = (options && options.noticeId) || activeTechnicalNoticeId
        if (noticeId) {
          await loadTechnicalNoticeDetail(query, noticeId, { loading: false })
        }
        if (technicalNoticeMatchDetail && options && options.lineId === technicalNoticeMatchDetail.lineId) {
          setTechnicalNoticeMatchDetail(null)
        }
      }
      return result.success !== false
    } catch (error) {
      setNotice({ type: 'error', message: error.message || t('actionFailed') })
      return false
    } finally {
      setBusy('')
    }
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
      return result.data && Array.isArray(result.data.items) ? result.data.items : []
    } catch (error) {
      notify('error', error.message || t('actionFailed'))
      throw error
    }
  }

  function getKnowledgebaseOptions(source) {
    const meta = (source && source.meta) || {}
    return Array.isArray(meta.knowledgebaseOptions) ? meta.knowledgebaseOptions : []
  }

  if (!context) {
    return <div className="xui-app bom-root bom-technical-notice-root">{t('loadingData')}</div>
  }

  return (
    <div className="xui-app bom-root bom-technical-notice-root">
      {loading ? <div className="xui-notice">{t('loadingData')}</div> : null}
      <TechnicalNoticeView
        data={technicalNoticeData}
        openTabs={technicalNoticeTabs}
        activeNoticeId={activeTechnicalNoticeId}
        tabDataById={technicalNoticeTabData}
        matchDrafts={technicalNoticeMatchDrafts}
        drafts={lineDrafts}
        matchDetail={technicalNoticeMatchDetail}
        matchDetailBusy={technicalNoticeMatchDetailBusy}
        busy={busy}
        t={t}
        onOpenNotice={openTechnicalNoticeTab}
        onActivateNotice={activateTechnicalNoticeTab}
        onCloseNotice={closeTechnicalNoticeTab}
        onMatchMaterials={matchTechnicalNoticeMaterials}
        onUpdateMatchDraft={updateTechnicalNoticeMatchDraft}
        onOpenMatchDetail={openTechnicalNoticeMaterialMatchDetail}
        onCloseMatchDetail={closeTechnicalNoticeMaterialMatchDetail}
        onSelectMatchCandidate={selectTechnicalNoticeMaterialCandidate}
        onFindOriginalBom={findTechnicalNoticeOriginalBom}
        onReviewLine={reviewTechnicalNoticeLine}
        onConfirmMaterialMerge={confirmMaterialMasterMerge}
        onSearchStandardMaterials={searchStandardMaterialMasters}
      />
    </div>
  )
}

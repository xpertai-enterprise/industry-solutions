import * as React from 'react'
import {
  Alert02Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  BotIcon,
  BoxIcon,
  BoxesIcon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  CircleDotIcon,
  CopyIcon,
  FileTextIcon,
  GitCompareArrowsIcon,
  Layers01Icon,
  Loading02Icon,
  PackagePlusIcon,
  RefreshCwIcon,
  Search01Icon,
  SendIcon,
  ShieldAlertIcon,
  SparklesIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Badge, Button, Checkbox, Input, Progress, Select, SelectContent, SelectItem, SelectTrigger,
  SelectValue, Tabs, TabsContent, TabsList, TabsTrigger, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject, type JsonValue } from '../../bridge'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, displayValue, requestItem, uniqueKey } from '../../shared/data'

type Decision = 'accepted' | 'modified' | 'ignored' | 'conflict'
type ReviewPane = 'queue' | 'detail'
type DetailTab = 'decision' | 'structure' | 'evidence' | 'agent'

export function ConfigurationDifferenceWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview } = props
  const zh = props.i18n.locale === 'zh-Hans'
  const [data, setData] = React.useState<JsonObject>()
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const [selectedDifferenceId, setSelectedDifferenceId] = React.useState('')
  const [selectedNodeKey, setSelectedNodeKey] = React.useState('')
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())
  const [search, setSearch] = React.useState('')
  const [onlyDifferences, setOnlyDifferences] = React.useState(false)
  const [onlyPending, setOnlyPending] = React.useState(false)
  const [reviewPane, setReviewPane] = React.useState<ReviewPane>('queue')
  const [detailTab, setDetailTab] = React.useState<DetailTab>('decision')
  const [decision, setDecision] = React.useState<Decision>('accepted')
  const [comment, setComment] = React.useState(zh ? '按案例需求与证据确认' : 'Confirmed against case requirements and evidence')
  const autoGenerateRef = React.useRef(false)
  const initializedReviewCaseRef = React.useRef('')
  const revision = numberValue(overview['revision'])
  const baselineId = stringValue(objectValue(overview['references'])?.['baselineId'])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const next = await requestItem('configuration_projection', caseId)
      setData(next)
      const nodes = objectArray(next?.['nodes'])
      setExpanded((current) => current.size ? current : new Set(nodes.map((node) => stringValue(node['nodeKey']))))
      const differences = objectArray(next?.['differences'])
      setSelectedDifferenceId((current) => differences.some((item) => stringValue(item['id']) === current) ? current : stringValue(differences[0]?.['id']))
      if (initializedReviewCaseRef.current !== caseId) {
        initializedReviewCaseRef.current = caseId
        setReviewPane(differences.some((item) => stringValue(item['decision']) === 'pending') || !differences.length ? 'queue' : 'detail')
      }
    } finally {
      setLoading(false)
    }
  }, [caseId])

  React.useEffect(() => { void load() }, [load, revision])

  const projection = objectValue(data?.['projection'])
  const root = objectValue(data?.['root'])
  const gate = objectValue(data?.['gate'])
  const nodes = objectArray(data?.['nodes'])
  const differences = objectArray(data?.['differences'])
  const selectedDifference = differences.find((item) => stringValue(item['id']) === selectedDifferenceId) ?? differences[0]
  const selectedDifferenceIndex = selectedDifference ? differences.findIndex((item) => stringValue(item['id']) === stringValue(selectedDifference['id'])) : -1
  const queueDifferences = differences.filter((item) => !onlyPending || stringValue(item['decision']) === 'pending')
  const selectedEffect = stringValue(objectValue(selectedDifference?.['resolution'])?.['effect']) || (stringValue(selectedDifference?.['ruleCode']) ? 'material_structure' : 'root_attribute')
  const pendingCount = numberValue(projection?.['pendingCount'])
  const blockerCount = numberValue(projection?.['blockerCount'])
  const confirmedCount = differences.filter((item) => ['accepted', 'modified', 'ignored'].includes(stringValue(item['decision']))).length
  const newMaterialCount = numberValue(projection?.['newMaterialCount'])
  const impactMap = React.useMemo(() => {
    const result = new Map<string, JsonObject[]>()
    for (const difference of differences) {
      for (const key of stringArray(difference['affectedNodeKeys'])) result.set(key, [...(result.get(key) ?? []), difference])
    }
    return result
  }, [differences])
  const childrenCount = React.useMemo(() => {
    const result = new Map<string, number>()
    for (const node of nodes) {
      const parent = stringValue(node['parentNodeKey'])
      if (parent) result.set(parent, (result.get(parent) ?? 0) + 1)
    }
    return result
  }, [nodes])

  React.useEffect(() => {
    if (props.readOnly || loading || projection || gate?.['ready'] !== true || autoGenerateRef.current) return
    autoGenerateRef.current = true
    void (async () => {
      setBusy('generate')
      try {
        const result = await remoteBridge.executeAction('generate_configuration_projection', {
          caseId, expectedRevision: revision,
          changeSummary: 'Generate Case Configuration Projection from selected standard PBOM',
          idempotencyKey: uniqueKey('configuration-projection')
        })
        if (!actionSucceeded(result)) throw new Error('generate_configuration_projection')
        await props.onRefreshOverview()
        await load()
      } catch {
        remoteBridge.notify('error', zh ? '配置差异计算失败' : 'Configuration projection failed')
      } finally { setBusy('') }
    })()
  }, [caseId, gate, load, loading, projection, props, revision, zh])

  React.useEffect(() => {
    if (!selectedDifference) return
    const firstNode = stringArray(selectedDifference['affectedNodeKeys'])[0]
    if (firstNode) setSelectedNodeKey(firstNode)
    const current = stringValue(selectedDifference['decision'])
    setDecision(current && current !== 'pending' ? current as Decision : 'accepted')
    setComment(stringValue(selectedDifference['decisionComment']) || (zh ? '按案例需求与证据确认' : 'Confirmed against case requirements and evidence'))
  }, [selectedDifferenceId])

  const visibleNodes = React.useMemo(() => {
    const byKey = new Map(nodes.map((node) => [stringValue(node['nodeKey']), node]))
    const isVisible = (node: JsonObject) => {
      let parent = stringValue(node['parentNodeKey'])
      while (parent) {
        if (!expanded.has(parent)) return false
        parent = stringValue(byKey.get(parent)?.['parentNodeKey'])
      }
      return true
    }
    const term = search.trim().toLowerCase()
    return nodes.filter((node) => {
      if (!isVisible(node)) return false
      if (onlyDifferences && !impactMap.has(stringValue(node['nodeKey']))) return false
      if (!term) return true
      return `${stringValue(node['itemNumber'])} ${stringValue(node['name'])}`.toLowerCase().includes(term)
    })
  }, [expanded, impactMap, nodes, onlyDifferences, search])

  const recalculate = async () => {
    setBusy('generate')
    try {
      const result = await remoteBridge.executeAction('generate_configuration_projection', {
        caseId, expectedRevision: revision, changeSummary: 'Recalculate Case Configuration Projection',
        idempotencyKey: uniqueKey('configuration-recalculate')
      })
      if (!actionSucceeded(result)) throw new Error('generate_configuration_projection')
      await props.onRefreshOverview(); await load()
      remoteBridge.notify('success', zh ? '配置差异已重新计算' : 'Configuration differences recalculated')
    } catch { remoteBridge.notify('error', zh ? '重新计算失败' : 'Recalculation failed') } finally { setBusy('') }
  }

  const saveDecision = async () => {
    if (!projection || !selectedDifference || comment.trim().length < 2) return
    setBusy('review')
    try {
      const result = await remoteBridge.executeAction('review_configuration_difference', {
        caseId, expectedRevision: revision, projectionId: stringValue(projection['id']), differenceId: stringValue(selectedDifference['id']),
        decision, resolution: objectValue(selectedDifference['resolution']) ?? {}, comment: comment.trim(), decisionSource: 'human',
        changeSummary: `Review configuration difference ${stringValue(selectedDifference['featureKey'])}`,
        idempotencyKey: uniqueKey('configuration-review')
      })
      if (!actionSucceeded(result)) throw new Error('review_configuration_difference')
      await props.onRefreshOverview(); await load()
      remoteBridge.notify('success', zh ? '本项决策已保存' : 'Decision saved')
    } catch { remoteBridge.notify('error', zh ? '保存决策失败' : 'Failed to save decision') } finally { setBusy('') }
  }

  const sendToAgent = async (allPending = false) => {
    const targets = allPending ? differences.filter((item) => stringValue(item['decision']) === 'pending') : selectedDifference ? [selectedDifference] : []
    if (!projection || !targets.length) return
    setBusy('agent')
    try {
      const summary = targets.map((item) => `${stringValue(item['id'])}: ${stringValue(item['featureName'])} (${stringValue(item['differenceType'])}, risk=${stringValue(item['riskLevel'])})`).join('\n')
      const result = await remoteBridge.invokeClientCommand('assistant.chat.send_message', {
        text: zh
          ? `请处理 BOM Case ${caseId} 的配置差异。先调用 bom_lifecycle_get_configuration_projection 获取完整 PBOM、证据、规则和当前决策，再逐项调用 bom_lifecycle_review_configuration_difference 给出决定。不要确认整份投影，也不要生成技术 BOM。\n投影ID: ${stringValue(projection['id'])}\n待处理：\n${summary}`
          : `Review the Configuration Differences for BOM Case ${caseId}. First call bom_lifecycle_get_configuration_projection, then decide each listed item with bom_lifecycle_review_configuration_difference. Do not confirm the projection or create a Technical BOM.\nProjection: ${stringValue(projection['id'])}\nItems:\n${summary}`,
        clientMessageId: `configuration-review:${caseId}:${Date.now()}`,
        followUpMode: 'queue',
        state: { bomLifecycle: { action: 'review_configuration_differences', caseId, projectionId: stringValue(projection['id']), differenceIds: targets.map((item) => stringValue(item['id'])) } }
      })
      if (result['success'] === false) throw new Error('assistant_chat_unavailable')
      remoteBridge.notify('success', zh ? '已发送到右侧 Agent 对话' : 'Sent to the Agent chat')
    } catch { remoteBridge.notify('error', zh ? '无法发送到 Agent 对话' : 'Unable to send to Agent') } finally { setBusy('') }
  }

  const confirmAll = async () => {
    if (!projection || !baselineId || pendingCount || blockerCount) return
    setBusy('confirm')
    try {
      const result = await remoteBridge.executeAction('confirm_configuration_projection', {
        caseId, expectedRevision: revision, projectionId: stringValue(projection['id']), baselineId,
        changeSummary: 'Human confirmed all Configuration Differences and requested Technical BOM materialization',
        idempotencyKey: uniqueKey('configuration-confirm')
      })
      if (!actionSucceeded(result)) throw new Error('confirm_configuration_projection')
      remoteBridge.notify('success', zh ? '已生成技术 BOM 草稿' : 'Technical BOM draft generated')
      await props.onRefreshOverview(); props.onNavigate('technical-bom')
    } catch { remoteBridge.notify('error', zh ? '确认或生成技术 BOM 失败' : 'Confirmation failed') } finally { setBusy('') }
  }

  const selectDifferenceAt = (index: number) => {
    const item = differences[index]
    if (!item) return
    setSelectedDifferenceId(stringValue(item['id']))
    setReviewPane('detail')
  }

  if (loading && !data) return <div className="grid min-h-[720px] place-items-center bg-background text-muted-foreground"><Icon icon={Loading02Icon} className="size-6 animate-spin" /></div>

  return <main className="min-h-screen bg-background text-foreground" data-testid="configuration-difference-workspace">
    <header className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-4 px-4 py-3">
        <Button variant="outline" size="sm" onClick={props.onBack}><Icon icon={ArrowLeft02Icon} className="size-4" />{zh ? '返回全流程' : 'Back to flow'}</Button>
        <div className="min-w-[150px]"><h1 className="text-xl font-semibold tracking-tight">{zh ? '配置差异确认' : 'Configuration Difference Review'}</h1></div>
        <HeaderFact label={zh ? '案例ID' : 'Case'} value={`${stringValue(data?.['case'] && objectValue(data['case'])?.['caseNo']) || stringValue(overview['caseNo'])} · R${revision}`} copy />
        <HeaderFact label="PBOM" value={root ? `${stringValue(root['itemNumber'])} · ${stringValue(root['version'])}` : '—'} copy />
        <HeaderFact label={zh ? '投影' : 'Projection'} value={projection ? `CP-R${numberValue(projection['revision'])}` : '—'} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex overflow-hidden rounded-md border text-xs font-medium"><span className="bg-amber-500/10 px-3 py-2 text-amber-700">{zh ? '待处理' : 'Pending'} {pendingCount}</span><span className="border-l bg-emerald-500/10 px-3 py-2 text-emerald-700">{zh ? '已确认' : 'Confirmed'} {confirmedCount}</span><span className="border-l bg-red-500/10 px-3 py-2 text-red-700">{zh ? '阻断' : 'Blocked'} {blockerCount}</span></div>
          {props.readOnly ? <Badge variant="outline" data-testid="workspace-readonly-badge">{zh ? '只读模式' : 'Read-only'}</Badge> : <>
            <Button variant="outline" size="sm" disabled={busy !== '' || gate?.['canRecalculate'] !== true} onClick={() => void recalculate()}><Icon icon={RefreshCwIcon} className={cn('size-4', busy === 'generate' && 'animate-spin')} />{zh ? '重新计算' : 'Recalculate'}</Button>
            <Button size="sm" disabled={!projection || pendingCount > 0 || blockerCount > 0 || busy !== ''} onClick={() => void confirmAll()}><Icon icon={Tick02Icon} className="size-4" />{zh ? '确认全部并生成技术 BOM' : 'Confirm and generate Technical BOM'}</Button>
          </>}
        </div>
      </div>
    </header>

    <div className="mx-auto grid max-w-[1800px] gap-3 p-4 md:grid-cols-[minmax(560px,1.05fr)_minmax(500px,.95fr)]">
      <section className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-sm">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-[220px] flex-1"><Icon icon={Search01Icon} className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder={zh ? '搜索物料号 / 名称' : 'Search item number / name'} value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <label className="flex h-9 items-center gap-2 rounded-md border px-3 text-sm"><Checkbox checked={onlyDifferences} onCheckedChange={(value) => setOnlyDifferences(value === true)} />{zh ? '仅看差异' : 'Differences only'}</label>
          <Button variant="outline" size="sm" onClick={() => setExpanded(new Set(nodes.map((node) => stringValue(node['nodeKey']))))}><Icon icon={Layers01Icon} className="size-4" />{zh ? '全部展开' : 'Expand all'}</Button>
          <Badge variant="outline">{zh ? '节点数' : 'Nodes'} {nodes.length}</Badge>
        </div>
        <div className="grid grid-cols-[minmax(300px,1fr)_70px_110px_120px] border-b bg-muted/35 px-3 py-2 text-xs font-medium text-muted-foreground"><span>{zh ? '结构/物料号与名称' : 'Structure / item and name'}</span><span>{zh ? '数量' : 'Qty'}</span><span>{zh ? '规格' : 'Spec'}</span><span>{zh ? '差异状态' : 'Difference'}</span></div>
        <div className="h-[700px] overflow-auto">
          {visibleNodes.map((node) => {
            const nodeKey = stringValue(node['nodeKey']); const impacts = impactMap.get(nodeKey) ?? []; const hasChildren = (childrenCount.get(nodeKey) ?? 0) > 0; const active = selectedNodeKey === nodeKey
            return <button key={nodeKey} type="button" className={cn('grid w-full grid-cols-[minmax(300px,1fr)_70px_110px_120px] items-center border-b px-3 py-2.5 text-left text-sm hover:bg-muted/40', active && 'bg-primary/5 ring-1 ring-inset ring-primary/20')} onClick={() => { setSelectedNodeKey(nodeKey); if (impacts[0]) { setSelectedDifferenceId(stringValue(impacts[0]['id'])); setReviewPane('detail') } }}>
              <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: `${numberValue(node['level']) * 18}px` }}>
                {hasChildren ? <span role="button" tabIndex={0} className="grid size-5 shrink-0 place-items-center rounded hover:bg-muted" onClick={(event) => { event.stopPropagation(); setExpanded((current) => toggleSet(current, nodeKey)) }}>{expanded.has(nodeKey) ? <Icon icon={ArrowDown01Icon} className="size-4" /> : <Icon icon={ArrowRight01Icon} className="size-4" />}</span> : <span className="size-5" />}
                {numberValue(node['level']) === 0 ? <Icon icon={BoxesIcon} className="size-4 shrink-0" /> : numberValue(node['level']) === 1 ? <Icon icon={BoxIcon} className="size-4 shrink-0 text-muted-foreground" /> : <Icon icon={FileTextIcon} className="size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0"><span className="block truncate font-mono text-xs font-medium">{stringValue(node['itemNumber']) || nodeKey}</span><span className="block truncate text-xs text-muted-foreground">{stringValue(node['name'])}</span></span>
              </span>
              <span>{displayValue(node['quantity'])} {stringValue(node['unit'])}</span>
              <span className="truncate text-xs text-muted-foreground">{stringValue(node['dimension']) || stringValue(node['material']) || stringValue(node['version']) || '—'}</span>
              <span>{impacts.length ? <DifferenceNodeBadges differences={impacts} zh={zh} /> : <span className="text-xs text-muted-foreground">— {zh ? '无差异' : 'No difference'}</span>}</span>
            </button>
          })}
          {!visibleNodes.length && <div className="grid h-60 place-items-center text-sm text-muted-foreground">{zh ? '没有符合条件的节点' : 'No matching nodes'}</div>}
        </div>
      </section>

      <section className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-sm">
        <Tabs value={reviewPane} onValueChange={(value) => setReviewPane(value as ReviewPane)} className="flex h-full min-h-[790px] flex-col">
          <div className="border-b p-2">
            <TabsList className="h-auto w-full justify-start bg-muted/50 p-1" aria-label={zh ? '配置差异审查视图' : 'Configuration difference review views'}>
              <TabsTrigger value="queue" className="gap-2 px-3 py-2" data-testid="difference-queue-tab"><Icon icon={GitCompareArrowsIcon} className="size-4" />{props.i18n.t('configurationDifference.queueTab', { count: differences.length })}</TabsTrigger>
              <TabsTrigger value="detail" className="gap-2 px-3 py-2" disabled={!selectedDifference} data-testid="difference-detail-tab"><Icon icon={FileTextIcon} className="size-4" />{props.i18n.t('configurationDifference.detailTab', { index: selectedDifferenceIndex + 1, total: differences.length })}</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="queue" className="m-0 flex min-h-0 flex-1 flex-col" data-testid="difference-queue-panel">
            <div className="flex items-center justify-between border-b px-4 py-3"><div><h2 className="font-semibold">{zh ? '差异审查队列' : 'Difference review queue'}</h2><p className="mt-1 text-xs text-muted-foreground">{zh ? '选择一项进入详情；队列与处理表单不再争用纵向空间。' : 'Select an item to open its detail; the queue now uses the full panel height.'}</p></div><label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={onlyPending} onCheckedChange={(value) => setOnlyPending(value === true)} />{zh ? '仅看待处理' : 'Pending only'}</label></div>
            <div className="min-h-0 flex-1 overflow-auto">
              <div className="sticky top-0 z-10 grid grid-cols-[34px_minmax(120px,1fr)_82px_minmax(130px,1.2fr)_62px_72px] border-b bg-muted/95 px-3 py-2 text-xs font-medium text-muted-foreground backdrop-blur"><span>#</span><span>{zh ? '差异项（Feature）' : 'Feature'}</span><span>{zh ? '类型' : 'Type'}</span><span>{zh ? '影响节点' : 'Affected node'}</span><span>{zh ? '严重性' : 'Risk'}</span><span>{zh ? '置信度' : 'Confidence'}</span></div>
              {queueDifferences.map((item) => {
                const absoluteIndex = differences.findIndex((difference) => stringValue(difference['id']) === stringValue(item['id']))
                return <button key={stringValue(item['id'])} type="button" className={cn('grid w-full grid-cols-[34px_minmax(120px,1fr)_82px_minmax(130px,1.2fr)_62px_72px] items-center border-b px-3 py-3 text-left text-xs hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', stringValue(item['id']) === stringValue(selectedDifference?.['id']) && 'bg-primary/10')} onClick={() => selectDifferenceAt(absoluteIndex)}>
                  <span className="flex items-center gap-2"><Icon icon={CircleDotIcon} className={cn('size-3', stringValue(item['id']) === stringValue(selectedDifference?.['id']) ? 'text-primary' : 'text-muted-foreground')} />{absoluteIndex + 1}</span><span className="min-w-0"><span className="block truncate font-medium">{stringValue(item['featureName'])}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{ProjectionEffectLabel(item, zh)}</span></span><DifferenceTypeBadge type={stringValue(item['differenceType'])} zh={zh} /><span className="truncate text-muted-foreground">{affectedPath(nodes, stringArray(item['affectedNodeKeys'])[0])}</span><RiskBadge risk={stringValue(item['riskLevel'])} zh={zh} /><span>{Math.round(numberValue(item['confidence']) * 100)}%</span>
                </button>
              })}
              {!queueDifferences.length && <div className="grid h-60 place-items-center px-6 text-center text-sm text-muted-foreground"><Icon icon={CheckmarkCircle02Icon} className="mb-2 size-7 text-emerald-600" />{differences.length ? (zh ? '当前筛选条件下没有待处理差异' : 'No pending differences match this filter') : (zh ? '当前 PBOM 与案例需求无配置差异' : 'No configuration differences')}</div>}
            </div>
          </TabsContent>

          <TabsContent value="detail" className="m-0 min-h-0 flex-1 overflow-auto" data-testid="difference-detail-panel">
          {selectedDifference ? <div>
            <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
              <div className="min-w-[180px] flex-1"><p className="text-xs text-muted-foreground">{props.i18n.t('configurationDifference.detailPosition', { index: selectedDifferenceIndex + 1, total: differences.length })}</p><h2 className="mt-1 truncate font-semibold">{stringValue(selectedDifference['featureName'])}</h2></div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" size="sm" onClick={() => setReviewPane('queue')} data-testid="difference-back-to-queue"><Icon icon={ArrowLeft02Icon} className="size-4" />{props.i18n.t('configurationDifference.backToQueue')}</Button>
                <Button variant="outline" size="sm" disabled={selectedDifferenceIndex <= 0} onClick={() => selectDifferenceAt(selectedDifferenceIndex - 1)} data-testid="difference-previous"><Icon icon={ArrowLeft01Icon} className="size-4" />{props.i18n.t('configurationDifference.previousItem')}</Button>
                <Button variant="outline" size="sm" disabled={selectedDifferenceIndex < 0 || selectedDifferenceIndex >= differences.length - 1} onClick={() => selectDifferenceAt(selectedDifferenceIndex + 1)} data-testid="difference-next">{props.i18n.t('configurationDifference.nextItem')}<Icon icon={ArrowRight01Icon} className="size-4" /></Button>
              </div>
            </div>
          <Tabs value={detailTab} onValueChange={(value) => setDetailTab(value as DetailTab)}>
            <TabsList className="m-3 mb-0"><TabsTrigger value="decision">{zh ? '处理' : 'Decision'}</TabsTrigger><TabsTrigger value="structure">{zh ? '结构影响' : 'Structure impact'}</TabsTrigger><TabsTrigger value="evidence">{zh ? '证据' : 'Evidence'}</TabsTrigger><TabsTrigger value="agent">Agent</TabsTrigger></TabsList>
            <TabsContent value="decision" className="m-0 space-y-3 p-4">
              <div className="grid gap-3 rounded-lg border p-3 md:grid-cols-3">
                <ValuePanel label={zh ? 'PBOM 当前值' : 'Current PBOM'} value={selectedDifference['pbomValue']} subtle />
                <ValuePanel label={zh ? '案例目标值' : 'Case target'} value={selectedDifference['targetValue']} />
                <div><p className="text-xs text-muted-foreground">{zh ? '投影分类 / 建议操作' : 'Projection class / action'}</p><div className="mt-2 flex flex-wrap gap-2"><ProjectionEffectBadge effect={selectedEffect} zh={zh} /><DifferenceTypeBadge type={stringValue(selectedDifference['differenceType'])} zh={zh} /></div><p className="mt-3 text-sm">{stringValue(selectedDifference['ruleExplanation']) || (selectedEffect === 'root_attribute' ? (zh ? '该差异更新技术 BOM 根节点属性，不创建物料行或新物料申请。' : 'This difference updates a root Technical BOM attribute without creating a material line or request.') : (zh ? '显式超级 BOM 规则要求变更物料结构。' : 'An explicit Super BOM rule requires a material-structure change.'))}</p></div>
              </div>
              <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_auto]"><div><p className="text-xs text-muted-foreground">{zh ? '影响节点路径' : 'Affected node path'}</p><p className="mt-1 font-mono text-xs">{affectedPath(nodes, stringArray(selectedDifference['affectedNodeKeys'])[0])}</p></div><div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">{zh ? '置信度' : 'Confidence'}</span><Progress className="w-24" value={numberValue(selectedDifference['confidence']) * 100} /><span className="text-sm font-semibold">{Math.round(numberValue(selectedDifference['confidence']) * 100)}%</span><RiskBadge risk={stringValue(selectedDifference['riskLevel'])} zh={zh} /></div></div>
              {!props.readOnly && <>
                <div className="grid gap-3 md:grid-cols-[190px_minmax(0,1fr)_120px]"><label className="space-y-1 text-sm"><span>{zh ? '人工决策' : 'Human decision'} *</span><Select value={decision} onValueChange={(value) => setDecision(value as Decision)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="accepted">{zh ? '采纳建议' : 'Accept proposal'}</SelectItem><SelectItem value="modified">{zh ? '人工修改后采纳' : 'Accept with edits'}</SelectItem><SelectItem value="ignored">{zh ? '保留 PBOM' : 'Keep PBOM'}</SelectItem><SelectItem value="conflict">{zh ? '标记为冲突' : 'Mark conflict'}</SelectItem></SelectContent></Select></label><label className="space-y-1 text-sm"><span>{zh ? '备注' : 'Comment'} *</span><Input maxLength={2000} placeholder={zh ? '说明决策依据（至少 2 个字符）' : 'Explain the decision'} value={comment} onChange={(event) => setComment(event.target.value)} /></label><Button className="self-end" disabled={comment.trim().length < 2 || busy !== ''} onClick={() => void saveDecision()}>{busy === 'review' ? <Icon icon={Loading02Icon} className="size-4 animate-spin" /> : <Icon icon={Tick02Icon} className="size-4" />}{zh ? '确认此项' : 'Confirm item'}</Button></div>
                <div className="grid gap-2 rounded-lg bg-muted/40 p-3 sm:grid-cols-[1fr_auto]"><div className="flex items-start gap-2"><Icon icon={BotIcon} className="mt-0.5 size-4 text-primary" /><div><p className="text-sm font-medium">{zh ? 'Agent 预览' : 'Agent preview'}</p><p className="mt-1 text-xs text-muted-foreground">{agentPreview(selectedDifference, zh)}</p></div></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy !== ''} onClick={() => void sendToAgent(false)}><Icon icon={SparklesIcon} className="size-4" />{zh ? '让 Agent 决定此项' : 'Ask Agent'}</Button><Button variant="outline" size="sm" disabled={!pendingCount || busy !== ''} onClick={() => void sendToAgent(true)}><Icon icon={SendIcon} className="size-4" />{zh ? '发送全部待处理项' : 'Send all pending'}</Button></div></div>
              </>}
            </TabsContent>
            <TabsContent value="structure" className="m-0 p-4"><div className="space-y-3"><h3 className="font-medium">{zh ? '受影响结构节点' : 'Affected structure nodes'}</h3>{stringArray(selectedDifference['affectedNodeKeys']).map((key) => { const node = nodes.find((item) => stringValue(item['nodeKey']) === key); return <button key={key} className="flex w-full items-center justify-between rounded-lg border p-3 text-left hover:bg-muted/40" onClick={() => setSelectedNodeKey(key)}><span><span className="font-mono text-xs">{stringValue(node?.['itemNumber']) || key}</span><span className="ml-3 text-sm">{stringValue(node?.['name'])}</span></span><Icon icon={ArrowRight01Icon} className="size-4" /></button>})}<div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">{zh ? '命中规则' : 'Matched rule'}</p><p className="mt-1 text-sm font-medium">{stringValue(selectedDifference['ruleCode']) || '—'} {stringValue(selectedDifference['ruleName'])}</p><p className="mt-1 text-xs text-muted-foreground">{stringValue(selectedDifference['ruleExplanation']) || (zh ? '未命中显式规则，需人工或 Agent 决策。' : 'No explicit rule matched; human or Agent decision is required.')}</p></div></div></TabsContent>
            <TabsContent value="evidence" className="m-0 p-4"><EvidencePanel difference={selectedDifference} zh={zh} /></TabsContent>
            <TabsContent value="agent" className="m-0 p-4"><div className="rounded-lg border p-4"><div className="flex items-center gap-2"><Icon icon={BotIcon} className="size-5 text-primary" /><h3 className="font-semibold">{zh ? '发送到右侧 ChatKit' : 'Send to the right-side ChatKit'}</h3></div><p className="mt-2 text-sm text-muted-foreground">{zh ? 'Agent 会读取同一份领域服务数据，调用相同的复核命令；最终确认并生成技术 BOM 仍保留为人工门禁。' : 'The Agent reads the same domain projection and uses the same review command. Final confirmation remains a human gate.'}</p>{!props.readOnly && <div className="mt-4 flex gap-2"><Button onClick={() => void sendToAgent(false)}><Icon icon={SparklesIcon} className="size-4" />{zh ? '处理当前差异' : 'Review current'}</Button><Button variant="outline" onClick={() => void sendToAgent(true)}><Icon icon={SendIcon} className="size-4" />{zh ? '处理全部待办' : 'Review all pending'}</Button></div>}</div></TabsContent>
          </Tabs>
        </div> : <div className="grid h-[540px] place-items-center text-sm text-muted-foreground"><Icon icon={CheckmarkCircle02Icon} className="mb-2 size-7 text-emerald-600" />{zh ? '当前 PBOM 与案例需求无配置差异' : 'No configuration differences'}</div>}
          </TabsContent>
        </Tabs>
      </section>
    </div>

    <footer className="sticky bottom-0 z-10 border-t bg-background/95 backdrop-blur"><div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-8 gap-y-2 px-5 py-3 text-sm"><Summary icon={CheckmarkCircle02Icon} tone="text-emerald-600" label={zh ? '完全匹配' : 'Matched'} value={numberValue(projection?.['unchangedNodeCount'])} /><Summary icon={Alert02Icon} tone="text-amber-600" label={zh ? '需变更' : 'Changes'} value={differences.filter((item) => stringValue(item['differenceType']) !== 'conflict').length} /><Summary icon={CancelCircleIcon} tone="text-red-600" label={zh ? '冲突' : 'Conflicts'} value={blockerCount} /><Summary icon={PackagePlusIcon} tone="text-blue-600" label={zh ? '新物料' : 'New materials'} value={newMaterialCount} /><div className={cn('ml-auto flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium', blockerCount ? 'bg-red-500/10 text-red-700' : pendingCount ? 'bg-amber-500/10 text-amber-700' : 'bg-emerald-500/10 text-emerald-700')}>{blockerCount ? <Icon icon={ShieldAlertIcon} className="size-4" /> : pendingCount ? <Icon icon={AlertCircleIcon} className="size-4" /> : <Icon icon={CheckmarkCircle02Icon} className="size-4" />}{blockerCount ? (zh ? `存在 ${blockerCount} 项冲突，阻断技术 BOM 生成。` : `${blockerCount} conflicts block Technical BOM generation.`) : pendingCount ? (zh ? `仍有 ${pendingCount} 项待处理。` : `${pendingCount} items remain.`) : (zh ? '全部差异已处理，可以生成技术 BOM。' : 'All differences are resolved.')}</div></div></footer>
  </main>
}

function HeaderFact({ label, value, copy = false }: { label: string; value: string; copy?: boolean }) { return <div className="border-l pl-4"><p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-0.5 flex items-center gap-1 whitespace-nowrap text-xs font-medium">{value}{copy && <Icon icon={CopyIcon} className="size-3 text-muted-foreground" />}</p></div> }
function Summary({ icon, tone, label, value }: { icon: IconSvgElement; tone: string; label: string; value: number }) { return <div className="flex items-center gap-2"><Icon icon={icon} className={cn('size-5', tone)} /><span>{label}</span><strong>{value}</strong></div> }
function ValuePanel({ label, value, subtle = false }: { label: string; value: JsonValue | undefined; subtle?: boolean }) { return <div><p className="text-xs text-muted-foreground">{label}</p><p className={cn('mt-2 break-words text-sm font-medium', subtle && 'text-muted-foreground')}>{displayValue(value)}</p></div> }
function DifferenceTypeBadge({ type, zh }: { type: string; zh: boolean }) { const labels: Record<string, string> = { add: zh ? '新增' : 'Add', replace: zh ? '替换' : 'Replace', remove: zh ? '移除' : 'Remove', update: zh ? '更新' : 'Update', conflict: zh ? '冲突' : 'Conflict' }; return <Badge variant="outline" className={cn(type === 'conflict' ? 'border-red-300 bg-red-50 text-red-700' : type === 'add' ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-amber-300 bg-amber-50 text-amber-700')}>{labels[type] ?? type}</Badge> }
function ProjectionEffectLabel(item: JsonObject, zh: boolean) { const effect = stringValue(objectValue(item['resolution'])?.['effect']) || (stringValue(item['ruleCode']) ? 'material_structure' : 'root_attribute'); return effect === 'material_structure' ? (zh ? '物料结构差异' : 'Material structure') : (zh ? '根节点属性差异' : 'Root attribute') }
function ProjectionEffectBadge({ effect, zh }: { effect: string; zh: boolean }) { return <Badge variant="outline" className={cn(effect === 'material_structure' ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-emerald-300 bg-emerald-50 text-emerald-700')}>{effect === 'material_structure' ? (zh ? '物料结构' : 'Material structure') : (zh ? '根节点属性' : 'Root attribute')}</Badge> }
function RiskBadge({ risk, zh }: { risk: string; zh: boolean }) { return <Badge variant="outline" className={cn(risk === 'high' || risk === 'critical' ? 'border-red-200 bg-red-50 text-red-700' : risk === 'medium' ? 'border-amber-200 bg-amber-50 text-amber-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}>{risk === 'high' || risk === 'critical' ? (zh ? '高' : 'High') : risk === 'medium' ? (zh ? '中' : 'Medium') : (zh ? '低' : 'Low')}</Badge> }
function DifferenceNodeBadges({ differences, zh }: { differences: JsonObject[]; zh: boolean }) { return <div className="flex flex-wrap gap-1">{differences.slice(0, 2).map((item) => <DifferenceTypeBadge key={stringValue(item['id'])} type={stringValue(item['differenceType'])} zh={zh} />)}</div> }
function EvidencePanel({ difference, zh }: { difference: JsonObject; zh: boolean }) { const evidence = objectArray(difference['evidence']); return <div className="space-y-3">{evidence.length ? evidence.map((item, index) => <div key={`${stringValue(item['requirementId'])}-${index}`} className="rounded-lg border p-3"><div className="flex items-center justify-between"><Badge variant="outline">{stringValue(item['sourceType']) || (zh ? '来源' : 'Source')}</Badge><span className="text-xs text-muted-foreground">{numberValue(item['page']) ? `${zh ? '第' : 'Page '}${numberValue(item['page'])}${zh ? '页' : ''}` : ''}</span></div><p className="mt-2 text-sm">{stringValue(item['evidenceText']) || (zh ? '证据文本由需求记录提供。' : 'Evidence is linked from the requirement record.')}</p><p className="mt-2 font-mono text-[11px] text-muted-foreground">{stringValue(item['requirementKey'])}</p></div>) : <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800"><Icon icon={Alert02Icon} className="mr-2 inline size-4" />{zh ? '此差异暂无可展示的证据锚点，需要人工复核。' : 'No displayable evidence anchor; human review is required.'}</div>}</div> }
function affectedPath(nodes: JsonObject[], nodeKey: string | undefined) { if (!nodeKey) return '—'; const byKey = new Map(nodes.map((node) => [stringValue(node['nodeKey']), node])); const parts: string[] = []; let current = byKey.get(nodeKey); let guard = 0; while (current && guard++ < 32) { parts.unshift(stringValue(current['name']) || stringValue(current['itemNumber']) || stringValue(current['nodeKey'])); current = byKey.get(stringValue(current['parentNodeKey'])) } return `/${parts.join(' / ')}` }
function agentPreview(difference: JsonObject, zh: boolean) { const type = stringValue(difference['differenceType']); const feature = stringValue(difference['featureName']); const risk = stringValue(difference['riskLevel']); return zh ? `目标需求引起“${feature}”${type === 'add' ? '新增' : type === 'conflict' ? '冲突' : '变更'}，风险为${risk === 'high' ? '高' : risk === 'medium' ? '中' : '低'}。Agent 将结合证据、规则和受影响节点给出决策。` : `The case target causes a ${type} for ${feature} at ${risk} risk. The Agent will evaluate evidence, rules and affected nodes.` }
function stringArray(value: JsonValue | undefined) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
function toggleSet(current: Set<string>, key: string) { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next }

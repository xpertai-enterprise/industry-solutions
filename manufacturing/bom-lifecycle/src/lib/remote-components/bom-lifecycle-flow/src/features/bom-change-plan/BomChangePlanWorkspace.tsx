import * as React from 'react'
import {
  CheckmarkCircle02Icon,
  GitMergeIcon,
  Layers01Icon,
  ListChecksIcon,
  Loading02Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bridge'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, requestItem, requestTable, uniqueKey } from '../../shared/data'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'

export function BomChangePlanWorkspace(props: StepWorkspaceProps) {
  const zh = props.i18n.locale === 'zh-Hans'
  const caseRevision = numberValue(props.overview['revision'])
  const [plan, setPlan] = React.useState<JsonObject>()
  const [operations, setOperations] = React.useState<JsonObject[]>([])
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const current = await requestItem('bom_change_plan', props.caseId)
      setPlan(current)
      if (current) setOperations((await requestTable('bom_change_operations', props.caseId, 1, 100)).items)
      else setOperations([])
    } finally { setLoading(false) }
  }, [props.caseId])
  React.useEffect(() => { void load() }, [load, caseRevision])

  const compile = async () => run('compile', 'generate_bom_change_plan', {
    caseId: props.caseId, expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-compile')
  })
  const confirm = async () => plan && run('confirm', 'plan_confirm', {
    caseId: props.caseId, planId: stringValue(plan['id']), expectedPlanRevision: numberValue(plan['revision']),
    expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-confirm'),
    reason: zh ? '人工确认全部 BOM 操作、冲突处置和排除项' : 'Human-confirmed all BOM operations, conflicts and exclusions'
  })
  const materialize = async () => plan && run('materialize', 'create_technical_bom_from_plan', {
    caseId: props.caseId, planId: stringValue(plan['id']), expectedPlanRevision: numberValue(plan['revision']),
    expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-materialize'),
    changeSummary: zh ? '从已确认 BOM 变更计划确定性物化技术 BOM' : 'Deterministically materialize the confirmed BOM change plan'
  }, true)
  const resolveConflict = async (conflict: JsonObject, targetNodeKey: string) => plan && run('resolve', 'plan_update', {
    caseId: props.caseId, planId: stringValue(plan['id']), expectedPlanRevision: numberValue(plan['revision']),
    expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-resolve'),
    conflictKey: stringValue(conflict['conflictKey']), targetNodeKey,
    reason: zh ? '人工确认当前 PBOM 目标节点并接受该操作' : 'Human-confirmed the current PBOM target and accepted the operation'
  })
  const excludeClause = async (conflict: JsonObject) => plan && run('exclude', 'plan_update', {
    caseId: props.caseId, planId: stringValue(plan['id']), expectedPlanRevision: numberValue(plan['revision']),
    expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-exclude'),
    excludeClauseId: stringValue(conflict['clauseId']),
    reason: zh ? '人工复核后将该条款排除出 BOM 变更计划' : 'Human-reviewed and excluded this clause from the BOM change plan'
  })
  const reviewOperations = async (operationKeys: string[], decision: 'accepted' | 'excluded') => plan && operationKeys.length && run(`review-${decision}`, 'plan_update', {
    caseId: props.caseId, planId: stringValue(plan['id']), expectedPlanRevision: numberValue(plan['revision']),
    expectedCaseRevision: caseRevision, operationId: uniqueKey('plan-review'), operationKeys, decision,
    reason: decision === 'accepted'
      ? zh ? '人工复核并接受 BOM 变更操作' : 'Human-reviewed and accepted the BOM change operation'
      : zh ? '人工复核并排除 BOM 变更操作' : 'Human-reviewed and excluded the BOM change operation'
  })

  const run = async (key: string, action: string, input: JsonObject, navigate = false) => {
    setBusy(key)
    try {
      const result = await remoteBridge.executeAction(action, input)
      if (!actionSucceeded(result)) throw new Error(action)
      await props.onRefreshOverview(); await load()
      if (navigate) props.onNavigate('technical-bom')
    } catch { remoteBridge.notify('error', zh ? '操作失败，请检查当前修订和阻断项' : 'Action failed; check revisions and blockers') } finally { setBusy('') }
  }

  const status = stringValue(plan?.['status']) || 'not_started'
  const conflicts = objectArray(plan?.['conflicts'])
  const pendingOperations = operations.filter((operation) => stringValue(operation['reviewStatus']) !== 'accepted')
  return <StepWorkspaceShell
    title={zh ? 'BOM 变更计划' : 'BOM change plan'}
    subtitle={zh ? '根据人工选择的 PBOM 编译可重放操作；计划确认前不会修改 BOM。' : 'Compile replayable operations against the human-selected PBOM; no BOM is changed before confirmation.'}
    role={zh ? 'BOM 工程师 + BOM 工程助手' : 'BOM engineer + BOM engineering Assistant'} status={status}
    version={`R${numberValue(plan?.['revision'])}`} overview={props.overview} i18n={props.i18n} readOnly={props.readOnly} onBack={props.onBack}
    refreshing={loading} onRefresh={() => void load()} actions={<>
      <Button size="sm" variant={plan ? 'outline' : 'default'} disabled={busy !== ''} onClick={() => void compile()}><Icon icon={ListChecksIcon} className="size-4" />{plan ? (zh ? '重新编译' : 'Recompile') : (zh ? '编译计划' : 'Compile')}</Button>
      {status === 'review_ready' && pendingOperations.length ? <Button size="sm" variant="outline" disabled={busy !== ''} onClick={() => void reviewOperations(pendingOperations.map((operation) => stringValue(operation['operationKey'])).filter(Boolean), 'accepted')}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{zh ? `接受全部 ${pendingOperations.length} 条` : `Accept all ${pendingOperations.length}`}</Button> : null}
      {status === 'review_ready' ? <Button size="sm" disabled={busy !== '' || pendingOperations.length > 0 || conflicts.length > 0} onClick={() => void confirm()}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{zh ? '确认计划' : 'Confirm'}</Button> : null}
      {status === 'confirmed' ? <Button size="sm" disabled={busy !== ''} onClick={() => void materialize()}><Icon icon={Layers01Icon} className="size-4" />{zh ? '物化技术 BOM' : 'Materialize TBOM'}</Button> : null}
    </>}
  >
    {loading && !plan ? <div className="grid h-72 place-items-center"><Icon icon={Loading02Icon} className="size-6 animate-spin" /></div> : !plan ? <Card><CardContent className="grid min-h-64 place-items-center text-center"><div><Icon icon={GitMergeIcon} className="mx-auto mb-3 size-8 text-muted-foreground" /><p className="font-medium">{zh ? '尚未编译变更计划' : 'No change plan compiled'}</p></div></CardContent></Card> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><Metric label={zh ? '有效操作' : 'Operations'} value={numberValue(plan['operationCount'])} /><Metric label={zh ? '冲突' : 'Conflicts'} value={numberValue(plan['conflictCount'])} danger /><Metric label={zh ? '新物料' : 'New materials'} value={numberValue(plan['newMaterialCount'])} /><Metric label={zh ? '排除条款' : 'Excluded clauses'} value={numberValue(plan['excludedClauseCount'])} /></div>
      <Card><CardHeader><CardTitle className="text-base">{zh ? '确定性操作' : 'Deterministic operations'}</CardTitle></CardHeader><CardContent className="p-0"><Rows items={operations} empty={zh ? '没有有效操作；零变更计划不能生成内容相同的新 BOM。' : 'No effective operations; a zero-change plan cannot create a duplicate BOM.'} onAccept={props.readOnly ? undefined : (operation) => void reviewOperations([stringValue(operation['operationKey'])], 'accepted')} onExcludeOperation={props.readOnly ? undefined : (operation) => void reviewOperations([stringValue(operation['operationKey'])], 'excluded')} disabled={busy !== ''} zh={zh} /></CardContent></Card>
      {conflicts.length ? <Card className="border-destructive/40"><CardHeader><CardTitle className="text-base text-destructive">{zh ? '需人工处置的冲突' : 'Conflicts requiring human resolution'}</CardTitle></CardHeader><CardContent className="p-0"><Rows items={conflicts} empty="" onResolve={props.readOnly ? undefined : (conflict, target) => void resolveConflict(conflict, target)} onExclude={props.readOnly ? undefined : (conflict) => void excludeClause(conflict)} disabled={busy !== ''} zh={zh} /></CardContent></Card> : null}
    </>}
  </StepWorkspaceShell>
}

function Metric({ label, value, danger = false }: { label: string; value: number; danger?: boolean }) {
  return <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle></CardHeader><CardContent className={danger && value ? 'text-2xl font-semibold text-destructive' : 'text-2xl font-semibold'}>{value}</CardContent></Card>
}

function Rows({ items, empty, onResolve, onExclude, onAccept, onExcludeOperation, disabled = false, zh = false }: {
  items: JsonObject[]
  empty: string
  onResolve?: (item: JsonObject, targetNodeKey: string) => void
  onExclude?: (item: JsonObject) => void
  onAccept?: (item: JsonObject) => void
  onExcludeOperation?: (item: JsonObject) => void
  disabled?: boolean
  zh?: boolean
}) {
  return <div className="divide-y">{items.map((item, index) => {
    const candidates = stringArray(item['candidateNodeKeys'])
    return <div key={stringValue(item['operationKey']) || stringValue(item['conflictKey']) || index} className="grid gap-2 p-3 md:grid-cols-[180px_160px_minmax(0,1fr)_minmax(120px,auto)] md:items-center">
      <Badge variant="outline" className="w-fit">{stringValue(item['type']) || stringValue(item['code'])}</Badge>
      <code className="truncate text-xs">{stringValue(item['targetNodeKey']) || stringValue(item['clauseId'])}</code>
      <span className="truncate text-sm text-muted-foreground">{JSON.stringify(item).slice(0, 300)}</span>
      {onExclude ? <div className="flex flex-wrap justify-end gap-1">{candidates.map((candidate) => <Button key={candidate} size="sm" variant="outline" disabled={disabled} onClick={() => onResolve?.(item, candidate)}>{candidate}</Button>)}<Button size="sm" variant="ghost" disabled={disabled} onClick={() => onExclude(item)}>{zh ? '排除条款' : 'Exclude'}</Button></div> : onAccept ? <div className="flex justify-end gap-1"><Badge variant="outline">{stringValue(item['reviewStatus']) || 'candidate'}</Badge>{stringValue(item['reviewStatus']) !== 'accepted' ? <><Button size="sm" variant="outline" disabled={disabled} onClick={() => onAccept(item)}>{zh ? '接受' : 'Accept'}</Button><Button size="sm" variant="ghost" disabled={disabled} onClick={() => onExcludeOperation?.(item)}>{zh ? '排除' : 'Exclude'}</Button></> : null}</div> : <span className="text-xs text-muted-foreground">{objectArray(item['evidence']).length} evidence</span>}
    </div>
  })}{!items.length ? <div className="grid h-36 place-items-center px-4 text-center text-sm text-muted-foreground">{empty}</div> : null}</div>
}

function stringArray(value: JsonObject[string]) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 20) : []
}

import * as React from 'react'
import {
  Add01Icon,
  Alert02Icon,
  ArrowRight01Icon,
  BoxesIcon,
  CheckmarkCircle02Icon,
  GitCompareArrowsIcon,
  ListChecksIcon,
  LockKeyholeIcon,
  PackagePlusIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger, Badge, Button, Dialog, DialogContent,
  DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, Input, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bridge'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, displayValue, requestItem, uniqueKey } from '../../shared/data'
import { Pager } from '../../shared/pager'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { useRemoteTable } from '../../shared/use-remote-table'
import { WorkflowStrip } from '../../shared/workflow-strip'

interface LineDraft {
  lineKey: string
  parentLineKey: string
  level: string
  componentRole: string
  materialNo: string
  materialName: string
  materialReferenceStatus: 'formal' | 'placeholder'
  quantity: string
  unit: string
}

const EMPTY_LINE: LineDraft = { lineKey: '', parentLineKey: '', level: '0', componentRole: '', materialNo: '', materialName: '', materialReferenceStatus: 'formal', quantity: '1', unit: '件' }

export function TechnicalBomWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview, i18n } = props
  const lines = useRemoteTable('bom_lines', caseId, 20)
  const requests = useRemoteTable('material_requests', caseId, 20)
  const [technicalBom, setTechnicalBom] = React.useState<JsonObject>()
  const [selectedLineId, setSelectedLineId] = React.useState('')
  const [busy, setBusy] = React.useState('')
  const [addOpen, setAddOpen] = React.useState(false)
  const [draft, setDraft] = React.useState<LineDraft>(EMPTY_LINE)
  const revision = numberValue(overview['revision'])
  const baselineId = stringValue(objectValue(overview['references'])?.['baselineId'])
  const selectedLine = lines.items.find((line) => stringValue(line['id']) === selectedLineId) ?? lines.items[0]
  const validationIssues = objectArray(technicalBom?.['validationIssues'])
  const openRequestCount = numberValue(objectValue(overview['counts'])?.['openMaterialRequestCount'])
  const technicalAttributes = objectValue(objectValue(selectedLine?.['featureSnapshot'])?.['technicalAttributes'])
  const canEdit = Boolean(technicalBom) && ['draft', 'reviewing', 'validated'].includes(stringValue(technicalBom?.['status']))
  const canLock = canEdit && stringValue(technicalBom?.['status']) === 'validated' && validationIssues.length === 0 && openRequestCount === 0

  const loadBom = React.useCallback(async () => setTechnicalBom(await requestItem('technical_bom', caseId)), [caseId])
  React.useEffect(() => { void loadBom() }, [loadBom])
  React.useEffect(() => {
    if (!selectedLineId && lines.items.length) setSelectedLineId(stringValue(lines.items[0]?.['id']))
  }, [lines.items, selectedLineId])

  const refresh = async () => {
    await Promise.all([loadBom(), lines.refresh(), requests.refresh(), props.onRefreshOverview()])
  }

  const run = async (actionKey: string, input: JsonObject, success: string, refreshAfter = true) => {
    setBusy(actionKey)
    try {
      const result = await remoteBridge.executeAction(actionKey, input)
      if (!actionSucceeded(result)) throw new Error(actionKey)
      remoteBridge.notify('success', success)
      if (refreshAfter) await refresh()
      return result
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
      return undefined
    } finally { setBusy('') }
  }

  const saveLine = async () => {
    if (!technicalBom) return
    const result = await run('upsert_bom_line', {
      caseId, expectedRevision: revision, technicalBomId: stringValue(technicalBom['id']),
      lineKey: draft.lineKey.trim(), ...(draft.parentLineKey.trim() ? { parentLineKey: draft.parentLineKey.trim() } : {}),
      level: Number(draft.level), ...(draft.componentRole.trim() ? { componentRole: draft.componentRole.trim() } : {}),
      ...(draft.materialNo.trim() ? { materialNo: draft.materialNo.trim() } : {}), ...(draft.materialName.trim() ? { materialName: draft.materialName.trim() } : {}),
      materialReferenceStatus: draft.materialReferenceStatus, quantity: Number(draft.quantity), unit: draft.unit.trim(), status: 'active', featureSnapshot: {},
      changeSummary: `Save Technical BOM line ${draft.lineKey.trim()}`, idempotencyKey: uniqueKey('upsert-bom-line')
    }, i18n.t('technicalBom.lineSaved'))
    if (result) { setAddOpen(false); setDraft(EMPTY_LINE) }
  }

  const mutate = (actionKey: 'validate_technical_bom' | 'lock_technical_bom') => technicalBom && run(actionKey, {
    caseId, expectedRevision: revision, technicalBomId: stringValue(technicalBom['id']),
    changeSummary: actionKey === 'validate_technical_bom' ? 'Validate Technical BOM before engineering review' : 'Human approved and locked Technical BOM for pricing',
    idempotencyKey: uniqueKey(actionKey)
  }, i18n.t(actionKey === 'validate_technical_bom' ? 'technicalBom.validated' : 'technicalBom.locked'))

  return <StepWorkspaceShell
    title={i18n.t('technicalBom.title')} subtitle={i18n.t('technicalBom.subtitle')} role={i18n.t('technicalBom.role')}
    status={technicalBom ? stringValue(technicalBom['status']) : i18n.t('technicalBom.notCreated')}
    version={technicalBom ? `TBOM-R${numberValue(technicalBom['revision'])}` : 'TBOM-R0'} overview={overview} i18n={i18n}
    refreshing={lines.loading} readOnly={props.readOnly} onBack={props.onBack} onRefresh={() => void refresh()}
    actions={!technicalBom ? <Button size="sm" disabled={!baselineId || busy !== ''} onClick={() => props.onNavigate('feature-projection')}><Icon icon={GitCompareArrowsIcon} className="size-4" />{i18n.t('node.feature')}</Button> : <><Dialog open={addOpen} onOpenChange={setAddOpen}><DialogTrigger asChild><Button size="sm" variant="outline" disabled={!canEdit}><Icon icon={Add01Icon} className="size-4" />{i18n.t('technicalBom.addLine')}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{i18n.t('technicalBom.addLine')}</DialogTitle><DialogDescription>{i18n.t('technicalBom.addLineHint')}</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><Field label={i18n.t('technicalBom.lineKey')} value={draft.lineKey} onChange={(value) => setDraft({ ...draft, lineKey: value })} /><Field label={i18n.t('technicalBom.parentLine')} value={draft.parentLineKey} onChange={(value) => setDraft({ ...draft, parentLineKey: value })} /><Field label={i18n.t('technicalBom.level')} value={draft.level} onChange={(value) => setDraft({ ...draft, level: value })} /><Field label={i18n.t('technicalBom.roleField')} value={draft.componentRole} onChange={(value) => setDraft({ ...draft, componentRole: value })} /><Field label={i18n.t('technicalBom.materialNo')} value={draft.materialNo} onChange={(value) => setDraft({ ...draft, materialNo: value })} /><Field label={i18n.t('technicalBom.materialName')} value={draft.materialName} onChange={(value) => setDraft({ ...draft, materialName: value })} /><Field label={i18n.t('technicalBom.quantity')} value={draft.quantity} onChange={(value) => setDraft({ ...draft, quantity: value })} /><Field label={i18n.t('technicalBom.unit')} value={draft.unit} onChange={(value) => setDraft({ ...draft, unit: value })} /><label className="space-y-1 text-sm"><span>{i18n.t('technicalBom.referenceStatus')}</span><Select value={draft.materialReferenceStatus} onValueChange={(value) => setDraft({ ...draft, materialReferenceStatus: value as LineDraft['materialReferenceStatus'] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="formal">{i18n.t('technicalBom.formal')}</SelectItem><SelectItem value="placeholder">{i18n.t('technicalBom.placeholder')}</SelectItem></SelectContent></Select></label></div><DialogFooter><Button variant="outline" onClick={() => setAddOpen(false)}>{i18n.t('actions.cancel')}</Button><Button disabled={!draft.lineKey.trim() || !draft.unit.trim() || Number(draft.quantity) <= 0 || busy !== ''} onClick={() => void saveLine()}>{i18n.t('technicalBom.saveLine')}</Button></DialogFooter></DialogContent></Dialog>
      <Button size="sm" variant="outline" disabled={!canEdit || busy !== ''} onClick={() => void mutate('validate_technical_bom')}><Icon icon={ListChecksIcon} className="size-4" />{i18n.t('technicalBom.validate')}</Button>
      <AlertDialog><AlertDialogTrigger asChild><Button size="sm" disabled={!canLock || busy !== ''}><Icon icon={LockKeyholeIcon} className="size-4" />{i18n.t('technicalBom.lock')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('technicalBom.lockTitle')}</AlertDialogTitle><AlertDialogDescription>{i18n.t('technicalBom.lockDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={() => void mutate('lock_technical_bom')}>{i18n.t('technicalBom.lock')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>}
  >
    <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_420px]">
      <section className="overflow-hidden rounded-lg border bg-card"><div className="flex flex-wrap items-center justify-between gap-3 border-b p-3"><div><h2 className="font-semibold">{i18n.t('technicalBom.hierarchy')}</h2><p className="mt-1 text-xs text-muted-foreground">{i18n.t('technicalBom.lineCount', { count: lines.total })}</p></div><Badge variant="outline">{validationIssues.length ? i18n.t('technicalBom.issueCount', { count: validationIssues.length }) : i18n.t('workspace.passed')}</Badge></div>
        {lines.loading ? <LoadingBlock label={i18n.t('state.loading')} /> : <div className="max-h-[600px] overflow-auto"><Table><TableHeader><TableRow><TableHead>{i18n.t('technicalBom.line')}</TableHead><TableHead>{i18n.t('technicalBom.roleField')}</TableHead><TableHead>{i18n.t('technicalBom.materialNo')}</TableHead><TableHead>{i18n.t('technicalBom.materialName')}</TableHead><TableHead>{i18n.t('technicalBom.quantity')}</TableHead><TableHead>{i18n.t('technicalBom.referenceStatus')}</TableHead><TableHead>{i18n.t('workspace.status')}</TableHead></TableRow></TableHeader><TableBody>{lines.items.map((line) => { const id = stringValue(line['id']); const placeholder = stringValue(line['materialReferenceStatus']) === 'placeholder'; return <TableRow key={id} className={cn('cursor-pointer', id === stringValue(selectedLine?.['id']) && 'bg-primary/5')} onClick={() => setSelectedLineId(id)}><TableCell><div className="flex items-center gap-1" style={{ paddingLeft: `${numberValue(line['level']) * 12}px` }}><Icon icon={ArrowRight01Icon} className="size-3 text-muted-foreground" /><span className="font-mono text-xs">{stringValue(line['lineKey'])}</span></div></TableCell><TableCell>{stringValue(line['componentRole']) || '—'}</TableCell><TableCell>{stringValue(line['materialNo']) || stringValue(line['lineKey'])}</TableCell><TableCell>{stringValue(line['materialName']) || '—'}</TableCell><TableCell>{displayValue(line['quantity'])} / {stringValue(line['unit'])}</TableCell><TableCell><StatusBadge label={placeholder ? i18n.t('technicalBom.placeholder') : i18n.t('technicalBom.formal')} tone={placeholder ? 'warning' : 'success'} /></TableCell><TableCell><StatusBadge label={stringValue(line['status'])} tone="success" /></TableCell></TableRow> })}</TableBody></Table></div>}
        <Pager page={lines.page} pageSize={lines.pageSize} total={lines.total} loading={lines.loading} i18n={i18n} onPrevious={lines.previous} onNext={lines.next} />
      </section>
      <aside className="space-y-3"><section className="rounded-lg border bg-card p-4"><div className="flex items-center gap-2"><Icon icon={BoxesIcon} className="size-4 text-primary" /><h2 className="font-semibold">{i18n.t('technicalBom.inspector')}</h2></div>{selectedLine ? <><dl className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-1 2xl:grid-cols-2"><Detail label={i18n.t('technicalBom.lineKey')} value={stringValue(selectedLine['lineKey'])} /><Detail label={i18n.t('technicalBom.roleField')} value={stringValue(selectedLine['componentRole'])} /><Detail label={i18n.t('technicalBom.materialNo')} value={stringValue(selectedLine['materialNo']) || '—'} /><Detail label={i18n.t('technicalBom.materialName')} value={stringValue(selectedLine['materialName']) || '—'} /></dl>{technicalAttributes && <div className="mt-4 border-t pt-4"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{i18n.t('technicalBom.technicalAttributes')}</h3><Badge variant="outline">{Object.keys(technicalAttributes).length}</Badge></div><div className="mt-3 space-y-2">{Object.entries(technicalAttributes).map(([featureKey, raw]) => { const attribute = objectValue(raw); return <div key={featureKey} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 rounded-md border p-3"><div><p className="font-mono text-xs text-muted-foreground">{featureKey}</p><p className="mt-1 text-sm font-medium">{displayValue(attribute?.['value'])}</p></div><div className="text-right"><p className="text-xs text-muted-foreground">{i18n.t('technicalBom.attributeSource')}</p><p className="mt-1 text-xs">{numberValue(attribute?.['confidence']) ? `${Math.round(numberValue(attribute?.['confidence']) * 100)}%` : '—'}</p></div></div> })}</div></div>}</> : <p className="mt-4 text-sm text-muted-foreground">{i18n.t('technicalBom.selectLine')}</p>}
        {selectedLine && stringValue(selectedLine['materialReferenceStatus']) === 'placeholder' && <Button className="mt-4 w-full" variant="outline" onClick={() => props.onNavigate('material-request')}><Icon icon={PackagePlusIcon} className="size-4" />{i18n.t('technicalBom.openMaterial')}</Button>}</section>
        <section className="rounded-lg border bg-card p-4"><div className="flex items-center gap-2"><Icon icon={Alert02Icon} className="size-4 text-amber-700" /><h2 className="font-semibold">{i18n.t('technicalBom.validation')}</h2></div><div className="mt-3 space-y-2">{validationIssues.length ? validationIssues.map((issue, index) => <div key={`${stringValue(issue['code'])}-${index}`} className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3"><p className="text-sm font-medium">{stringValue(issue['code'])}</p><p className="mt-1 text-xs text-muted-foreground">{stringValue(issue['message'])}</p></div>) : <div className="flex items-center gap-2 rounded-md bg-emerald-500/5 p-3 text-sm text-emerald-700"><Icon icon={CheckmarkCircle02Icon} className="size-4" />{i18n.t('technicalBom.noIssues')}</div>}</div></section>
      </aside>
    </div>
    <WorkflowStrip i18n={i18n} evidence={`${lines.total} ${i18n.t('technicalBom.lines')}`} agent="—" version={technicalBom ? `TBOM-R${numberValue(technicalBom['revision'])}` : 'TBOM-R0'} gate={validationIssues.length || openRequestCount ? i18n.t('technicalBom.gateBlocked', { count: uniqueBlockerCount(validationIssues, openRequestCount) }) : i18n.t('workspace.ready')} gateTone={validationIssues.length || openRequestCount ? 'warning' : 'success'} />
  </StepWorkspaceShell>
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label className="space-y-1 text-sm"><span>{label}</span><Input value={value} onChange={(event) => onChange(event.target.value)} /></label> }
function Detail({ label, value }: { label: string; value: string }) { return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{value}</dd></div> }

function uniqueBlockerCount(validationIssues: JsonObject[], openRequestCount: number) {
  const independentIssues = validationIssues.filter((issue) => stringValue(issue['code']) !== 'material_request_open')
  return openRequestCount + independentIssues.length
}

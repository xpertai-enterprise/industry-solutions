import * as React from 'react'
import {
  CheckmarkCircle02Icon,
  FileCheckIcon,
  GitCompareArrowsIcon,
  ListChecksIcon,
  Route01Icon,
  SearchCheckIcon,
  SendIcon,
  SparklesIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Badge, Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject, type JsonValue } from '../../bridge'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, displayValue, requestItem, uniqueKey } from '../../shared/data'
import { LoadingBlock } from '../../shared/status'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'

const NODE_COPY: Record<string, { title: string; subtitle: string; role: string }> = {
  'sales-inquiry-intake': { title: 'salesInquiry.intake', subtitle: 'salesInquiry.intakeSubtitle', role: 'salesInquiry.salesRole' },
  'sales-inquiry-parameters': { title: 'salesInquiry.parameters', subtitle: 'salesInquiry.parametersSubtitle', role: 'salesInquiry.salesRole' },
  'sales-inquiry-classification': { title: 'salesInquiry.classification', subtitle: 'salesInquiry.classificationSubtitle', role: 'salesInquiry.technicalRole' },
  'sales-inquiry-technical-review': { title: 'salesInquiry.technicalReview', subtitle: 'salesInquiry.technicalReviewSubtitle', role: 'salesInquiry.technicalRole' },
  'sales-inquiry-pbom-selection': { title: 'salesInquiry.pbom', subtitle: 'salesInquiry.pbomSubtitle', role: 'salesInquiry.bomRole' },
  'sales-inquiry-agreement': { title: 'salesInquiry.agreement', subtitle: 'salesInquiry.agreementSubtitle', role: 'salesInquiry.technicalRole' },
  'sales-inquiry-bom-handoff': { title: 'salesInquiry.bomHandoff', subtitle: 'salesInquiry.bomHandoffSubtitle', role: 'salesInquiry.bomRole' },
  'sales-inquiry-ipd-handoff': { title: 'salesInquiry.ipdHandoff', subtitle: 'salesInquiry.ipdHandoffSubtitle', role: 'salesInquiry.technicalRole' }
}

export function SalesInquiryWorkspace(props: StepWorkspaceProps) {
  const { caseId, nodeKey, overview, i18n } = props
  const [workspace, setWorkspace] = React.useState<JsonObject>()
  const [loading, setLoading] = React.useState(true)
  const [busy, setBusy] = React.useState('')
  const copy = NODE_COPY[nodeKey] ?? NODE_COPY['sales-inquiry-intake']
  const inquiry = objectValue(workspace?.['overview'])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      setWorkspace(await requestItem('sales_inquiry_workspace', caseId, { nodeKey }))
    } finally {
      setLoading(false)
    }
  }, [caseId, nodeKey])

  React.useEffect(() => { void load() }, [load])

  const execute = async (actionKey: string, input: JsonObject) => {
    setBusy(actionKey)
    try {
      const result = await remoteBridge.executeAction(actionKey, {
        caseId,
        expectedRevision: numberValue(overview['revision']),
        changeSummary: i18n.t('salesInquiry.changeSummary'),
        idempotencyKey: uniqueKey(actionKey),
        ...input
      })
      if (!actionSucceeded(result)) throw new Error(actionKey)
      remoteBridge.notify('success', i18n.t('salesInquiry.saved'))
      await props.onRefreshOverview()
      await load()
      return true
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
      return false
    } finally {
      setBusy('')
    }
  }

  const refresh = async () => {
    await Promise.all([props.onRefreshOverview(), load()])
  }

  return <StepWorkspaceShell
    title={i18n.t(copy.title as never)}
    subtitle={i18n.t(copy.subtitle as never)}
    role={i18n.t(copy.role as never)}
    status={stringValue(inquiry?.['status']) || i18n.t('status.active')}
    version={`R${numberValue(inquiry?.['revision'])}`}
    overview={overview}
    i18n={i18n}
    refreshing={loading}
    readOnly={props.readOnly}
    onBack={props.onBack}
    onRefresh={() => void refresh()}
  >
    {loading ? <LoadingBlock label={i18n.t('state.loading')} /> : !workspace ? <EmptyState i18n={i18n} /> : <NodeWorkspace
      nodeKey={nodeKey}
      workspace={workspace}
      busy={busy}
      readOnly={props.readOnly}
      execute={execute}
      i18n={i18n}
    />}
  </StepWorkspaceShell>
}

function NodeWorkspace({ nodeKey, workspace, busy, readOnly = false, execute, i18n }: {
  nodeKey: string
  workspace: JsonObject
  busy: string
  readOnly?: boolean
  execute: (actionKey: string, input: JsonObject) => Promise<boolean>
  i18n: StepWorkspaceProps['i18n']
}) {
  if (nodeKey === 'sales-inquiry-intake') return <Intake workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-parameters') return <Parameters workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-classification') return <Classification workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-technical-review') return <TechnicalReview workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-pbom-selection') return <PbomCandidates workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-agreement') return <Agreement workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  if (nodeKey === 'sales-inquiry-bom-handoff') return <BomHandoff workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
  return <IpdHandoff workspace={workspace} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />
}

function Intake({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const inquiry = objectValue(workspace['overview'])
  const [scenario, setScenario] = React.useState(stringValue(inquiry?.['applicationScenario']))
  const [quantity, setQuantity] = React.useState(String(numberValue(inquiry?.['quantity']) || 1))
  const [date, setDate] = React.useState(stringValue(inquiry?.['requestedDeliveryDate']))
  return <Panel icon={ListChecksIcon} title={i18n.t('salesInquiry.intake')} description={i18n.t('salesInquiry.intakeHint')}>
    <Field label={i18n.t('createCase.applicationScenario')}><Textarea disabled={readOnly} value={scenario} onChange={(event) => setScenario(event.target.value)} /></Field>
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={i18n.t('createCase.quantity')}><Input disabled={readOnly} type="number" min={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></Field>
      <Field label={i18n.t('createCase.requestedDeliveryDate')}><Input disabled={readOnly} type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
    </div>
    {!readOnly && <Button disabled={!scenario.trim() || Number(quantity) < 1 || busy !== ''} onClick={() => void execute('update_sales_inquiry', { applicationScenario: scenario.trim(), quantity: Number(quantity), ...(date ? { requestedDeliveryDate: date } : {}) })}>{i18n.t('salesInquiry.saveIntake')}</Button>}
  </Panel>
}

function Parameters({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const catalog = objectValue(workspace['catalog'])
  const definitions = objectArray(catalog?.['definitions'])
  const overview = objectValue(workspace['overview'])
  return <Panel icon={ListChecksIcon} title={i18n.t('salesInquiry.parameters')} description={i18n.t('salesInquiry.parametersHint')}>
    <div className="grid gap-3 lg:grid-cols-2">
      {definitions.map((definition) => <ParameterField key={stringValue(definition['key'])} definition={definition} busy={busy} readOnly={readOnly} execute={execute} i18n={i18n} />)}
    </div>
    <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
      <span className="text-sm text-muted-foreground">{i18n.t('salesInquiry.parameterProgress', { confirmed: numberValue(overview?.['confirmedParameterCount']), required: numberValue(overview?.['requiredParameterCount']) })}</span>
      {!readOnly && <Button disabled={objectArray(overview?.['missingRequiredKeys']).length > 0 || busy !== ''} onClick={() => void execute('confirm_inquiry_parameters', {})}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{i18n.t('salesInquiry.confirmParameters')}</Button>}
    </div>
  </Panel>
}

function ParameterField({ definition, busy, readOnly = false, execute, i18n }: { definition: JsonObject } & Omit<PanelProps, 'workspace'>) {
  const value = objectValue(definition['value'])
  const [input, setInput] = React.useState(valueText(value?.['normalizedValue']))
  const key = stringValue(definition['key'])
  return <div className="rounded-lg border bg-card p-3">
    <div className="mb-2 flex items-center justify-between gap-2"><div><div className="font-medium">{localized(definition['label'], i18n.locale)}</div><div className="text-xs text-muted-foreground">{key}</div></div>{value?.['confirmed'] === true ? <Badge variant="outline">{i18n.t('dialog.confirmed')}</Badge> : null}</div>
    <div className="flex gap-2"><Input disabled={readOnly} value={input} placeholder={stringValue(definition['unit'])} onChange={(event) => setInput(event.target.value)} />{!readOnly && <Button variant="outline" disabled={!input.trim() || busy !== ''} onClick={() => void execute('upsert_inquiry_parameter', { parameterKey: key, rawValue: input.trim(), normalizedValue: input.trim(), unit: stringValue(definition['unit']), source: 'manual', confirmed: true })}>{i18n.t('salesInquiry.saveParameter')}</Button>}</div>
  </div>
}

function Classification({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const current = objectValue(objectValue(workspace['overview'])?.['classification'])
  const [route, setRoute] = React.useState(stringValue(current?.['productRoute']) || 'standard')
  const [drive, setDrive] = React.useState(stringValue(current?.['driveType']) || 'asynchronous')
  const [reason, setReason] = React.useState(stringValue(current?.['reason']))
  return <Panel icon={Route01Icon} title={i18n.t('salesInquiry.classification')} description={i18n.t('salesInquiry.classificationHint')}>
    <div className="grid gap-4 sm:grid-cols-2"><Field label={i18n.t('salesInquiry.productRoute')}><Select disabled={readOnly} value={route} onValueChange={setRoute}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="standard">{i18n.t('salesInquiry.route.standard')}</SelectItem><SelectItem value="derivative">{i18n.t('salesInquiry.route.derivative')}</SelectItem><SelectItem value="new_product">{i18n.t('salesInquiry.route.newProduct')}</SelectItem></SelectContent></Select></Field><Field label={i18n.t('salesInquiry.driveType')}><Select disabled={readOnly} value={drive} onValueChange={setDrive}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="asynchronous">{i18n.t('salesInquiry.drive.asynchronous')}</SelectItem><SelectItem value="synchronous">{i18n.t('salesInquiry.drive.synchronous')}</SelectItem><SelectItem value="dc">{i18n.t('salesInquiry.drive.dc')}</SelectItem><SelectItem value="other">{i18n.t('salesInquiry.drive.other')}</SelectItem></SelectContent></Select></Field></div>
    <Field label={i18n.t('salesInquiry.reason')}><Textarea disabled={readOnly} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
    {!readOnly && <Button disabled={reason.trim().length < 3 || busy !== ''} onClick={() => void execute('classify_sales_inquiry', { productRoute: route, driveType: drive, confidence: 1, reason: reason.trim() })}><Icon icon={Route01Icon} className="size-4" />{i18n.t('salesInquiry.confirmClassification')}</Button>}
  </Panel>
}

function TechnicalReview({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const deviations = objectArray(workspace['deviations'])
  const [title, setTitle] = React.useState('')
  const [disposition, setDisposition] = React.useState('')
  const [severity, setSeverity] = React.useState('medium')
  return <Panel icon={GitCompareArrowsIcon} title={i18n.t('salesInquiry.technicalReview')} description={i18n.t('salesInquiry.technicalReviewHint')}>
    <div className="space-y-2">{deviations.map((item) => <SummaryRow key={stringValue(item['id'])} title={stringValue(item['title'])} value={`${stringValue(item['severity'])} · ${stringValue(item['status'])}`} />)}{!deviations.length ? <p className="text-sm text-muted-foreground">{i18n.t('salesInquiry.noDeviations')}</p> : null}</div>
    {!readOnly && <>
      <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"><Input value={title} placeholder={i18n.t('salesInquiry.deviationTitle')} onChange={(event) => setTitle(event.target.value)} /><Select value={severity} onValueChange={setSeverity}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['low', 'medium', 'high', 'critical'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select><Input value={disposition} placeholder={i18n.t('salesInquiry.disposition')} onChange={(event) => setDisposition(event.target.value)} /><Button variant="outline" disabled={!title.trim() || !disposition.trim() || busy !== ''} onClick={() => void execute('review_inquiry_deviation', { deviationKey: uniqueKey('deviation'), title: title.trim(), severity, disposition: disposition.trim(), status: 'accepted' })}>{i18n.t('salesInquiry.saveDeviation')}</Button></div>
      <Button disabled={busy !== ''} onClick={() => void execute('complete_inquiry_technical_review', {})}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{i18n.t('salesInquiry.completeReview')}</Button>
    </>}
  </Panel>
}

function PbomCandidates({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const candidates = objectArray(workspace['candidates'])
  const selected = objectValue(objectValue(workspace['overview'])?.['selectedCandidate'])
  const [candidateId, setCandidateId] = React.useState(stringValue(selected?.['id']))
  const [justification, setJustification] = React.useState('')
  return <Panel icon={SearchCheckIcon} title={i18n.t('salesInquiry.pbom')} description={i18n.t('salesInquiry.pbomHint')}>
    {!readOnly && <div className="flex justify-end"><Button variant="outline" disabled={busy !== '' || Boolean(selected)} onClick={() => void execute('match_inquiry_pbom_candidates', {})}><Icon icon={SparklesIcon} className="size-4" />{i18n.t('salesInquiry.matchPbom')}</Button></div>}
    <div className="grid gap-3 lg:grid-cols-2">{candidates.map((candidate) => <button type="button" key={stringValue(candidate['id'])} className={`rounded-lg border p-4 text-left transition ${candidateId === stringValue(candidate['id']) ? 'border-primary ring-1 ring-primary' : 'hover:bg-muted/30'}`} onClick={() => setCandidateId(stringValue(candidate['id']))}><div className="flex justify-between gap-2"><strong>{stringValue(candidate['pbomItemNumber'])} · {stringValue(candidate['pbomVersion'])}</strong><Badge>{numberValue(candidate['score'])}%</Badge></div><p className="mt-1 text-sm text-muted-foreground">{stringValue(candidate['pbomName'])}</p><p className="mt-3 text-xs text-muted-foreground">{i18n.t('salesInquiry.candidateStats', { matched: numberValue(candidate['matchedCount']), mismatch: numberValue(candidate['mismatchCount']), missing: numberValue(candidate['missingCount']) })}</p></button>)}</div>
    {!candidates.length ? <p className="text-sm text-muted-foreground">{i18n.t('salesInquiry.noCandidates')}</p> : null}
    {!readOnly && <div className="flex flex-col gap-2 sm:flex-row"><Input value={justification} placeholder={i18n.t('salesInquiry.selectionJustification')} onChange={(event) => setJustification(event.target.value)} /><Button disabled={!candidateId || justification.trim().length < 3 || busy !== '' || Boolean(selected)} onClick={() => void execute('select_inquiry_pbom_candidate', { candidateId, justification: justification.trim() })}>{i18n.t('salesInquiry.selectPbom')}</Button></div>}
  </Panel>
}

function Agreement({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const agreements = objectArray(workspace['agreements'])
  const current = agreements[0]
  return <Panel icon={FileCheckIcon} title={i18n.t('salesInquiry.agreement')} description={i18n.t('salesInquiry.agreementHint')}>
    {!readOnly && <div className="flex justify-end"><Button variant="outline" disabled={busy !== '' || stringValue(current?.['status']) === 'approved'} onClick={() => void execute('generate_inquiry_agreement', {})}><Icon icon={SparklesIcon} className="size-4" />{current ? i18n.t('salesInquiry.regenerateAgreement') : i18n.t('salesInquiry.generateAgreement')}</Button></div>}
    {current ? <div className="rounded-lg border bg-card p-5"><div className="mb-3 flex justify-between"><strong>{i18n.t('salesInquiry.agreementRevision', { revision: numberValue(current['revision']) })}</strong><Badge variant="outline">{stringValue(current['status'])}</Badge></div><pre className="whitespace-pre-wrap font-sans text-sm leading-6">{stringValue(current['renderedText'])}</pre></div> : <p className="text-sm text-muted-foreground">{i18n.t('salesInquiry.noAgreement')}</p>}
    {!readOnly && <Button disabled={!current || stringValue(current['status']) === 'approved' || busy !== ''} onClick={() => void execute('approve_inquiry_agreement', { agreementId: stringValue(current?.['id']) })}><Icon icon={CheckmarkCircle02Icon} className="size-4" />{i18n.t('salesInquiry.approveAgreement')}</Button>}
  </Panel>
}

function BomHandoff({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const overview = objectValue(workspace['overview'])
  const handoff = objectValue(overview?.['handoff'])
  const [caseNo, setCaseNo] = React.useState('')
  const [title, setTitle] = React.useState('')
  return <Panel icon={SendIcon} title={i18n.t('salesInquiry.bomHandoff')} description={i18n.t('salesInquiry.bomHandoffHint')}>
    {handoff ? <HandoffSummary handoff={handoff} i18n={i18n} /> : readOnly ? <p className="text-sm text-muted-foreground">{i18n.t('salesInquiry.unavailable')}</p> : <><div className="grid gap-4 sm:grid-cols-2"><Field label={i18n.t('salesInquiry.targetCaseNo')}><Input value={caseNo} onChange={(event) => setCaseNo(event.target.value)} /></Field><Field label={i18n.t('salesInquiry.targetCaseTitle')}><Input value={title} onChange={(event) => setTitle(event.target.value)} /></Field></div><Button disabled={!caseNo.trim() || busy !== ''} onClick={() => void execute('handoff_inquiry_to_bom', { targetCaseNo: caseNo.trim(), ...(title.trim() ? { targetTitle: title.trim() } : {}) })}><Icon icon={SendIcon} className="size-4" />{i18n.t('salesInquiry.createBomCase')}</Button></>}
  </Panel>
}

function IpdHandoff({ workspace, busy, readOnly = false, execute, i18n }: PanelProps) {
  const handoff = objectValue(objectValue(workspace['overview'])?.['handoff'])
  const [reference, setReference] = React.useState('')
  return <Panel icon={SendIcon} title={i18n.t('salesInquiry.ipdHandoff')} description={i18n.t('salesInquiry.ipdHandoffHint')}>
    {handoff ? <HandoffSummary handoff={handoff} i18n={i18n} /> : readOnly ? <p className="text-sm text-muted-foreground">{i18n.t('salesInquiry.unavailable')}</p> : <><Field label={i18n.t('salesInquiry.ipdReference')}><Input value={reference} onChange={(event) => setReference(event.target.value)} /></Field><Button disabled={!reference.trim() || busy !== ''} onClick={() => void execute('handoff_inquiry_to_ipd', { targetReference: reference.trim() })}><Icon icon={SendIcon} className="size-4" />{i18n.t('salesInquiry.handoffIpd')}</Button></>}
  </Panel>
}

type PanelProps = {
  workspace: JsonObject
  busy: string
  readOnly?: boolean
  execute: (actionKey: string, input: JsonObject) => Promise<boolean>
  i18n: StepWorkspaceProps['i18n']
}

function Panel({ icon, title, description, children }: { icon: IconSvgElement; title: string; description: string; children: React.ReactNode }) {
  return <section className="space-y-4 rounded-xl border bg-card p-5 shadow-sm"><div className="flex gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon icon={icon} className="size-5" /></div><div><h2 className="text-lg font-semibold">{title}</h2><p className="text-sm text-muted-foreground">{description}</p></div></div>{children}</section>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="space-y-1.5"><span className="text-sm font-medium">{label}</span>{children}</label>
}

function SummaryRow({ title, value }: { title: string; value: string }) {
  return <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"><span className="font-medium">{title}</span><span className="text-sm text-muted-foreground">{value}</span></div>
}

function HandoffSummary({ handoff, i18n }: { handoff: JsonObject; i18n: StepWorkspaceProps['i18n'] }) {
  return <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4"><div className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300"><Icon icon={CheckmarkCircle02Icon} className="size-5" />{i18n.t('salesInquiry.handoffComplete')}</div><dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><Summary label={i18n.t('salesInquiry.handoffTarget')} value={stringValue(handoff['target'])} /><Summary label={i18n.t('salesInquiry.targetCaseNo')} value={stringValue(handoff['targetCaseId']) || stringValue(handoff['targetReference'])} /></dl></div>
}

function Summary({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value || '—'}</dd></div>
}

function EmptyState({ i18n }: { i18n: StepWorkspaceProps['i18n'] }) {
  return <div className="grid min-h-72 place-items-center rounded-xl border border-dashed text-sm text-muted-foreground">{i18n.t('salesInquiry.unavailable')}</div>
}

function valueText(value: JsonValue | undefined) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return value == null ? '' : displayValue(value)
}

function localized(value: JsonValue | undefined, locale: string) {
  if (typeof value === 'string') return value
  const record = objectValue(value)
  return locale === 'zh-Hans' ? stringValue(record?.['zh_Hans']) || stringValue(record?.['en_US']) : stringValue(record?.['en_US']) || stringValue(record?.['zh_Hans'])
}

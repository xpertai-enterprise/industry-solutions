import * as React from 'react'
import {
  AlertCircleIcon,
  BoxesIcon,
  CheckmarkCircle02Icon,
  DatabaseIcon,
  FilterRemoveIcon,
  FlaskConicalIcon,
  GitCompareArrowsIcon,
  ListTreeIcon,
  LockKeyholeIcon,
  SearchCheckIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  TagsIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger, Badge, Button, Checkbox, Progress, Select,
  Input,
  SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody,
  TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsList, TabsTrigger,
  Textarea, cn
} from '@xpert-ai/plugin-shadcn-ui'
import {
  numberValue, objectArray, objectValue, remoteBridge, stringValue,
  type JsonObject
} from '../../bridge'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { actionSucceeded, displayValue, requestItem, uniqueKey } from '../../shared/data'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { StepWorkspaceShell } from '../../step-shell/StepWorkspaceShell'

export function PbomSelectionWorkspace(props: StepWorkspaceProps) {
  const { caseId, overview, i18n } = props
  const [match, setMatch] = React.useState<JsonObject>()
  const [features, setFeatures] = React.useState<JsonObject>()
  const [facets, setFacets] = React.useState<JsonObject>()
  const [manualFilters, setManualFilters] = React.useState<JsonObject>({})
  const [developmentOverride, setDevelopmentOverride] = React.useState(false)
  const [selectedCandidateId, setSelectedCandidateId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [loading, setLoading] = React.useState(true)
  const [loadingDetail, setLoadingDetail] = React.useState(false)
  const [facetsBusy, setFacetsBusy] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [justification, setJustification] = React.useState('')
  const revision = numberValue(overview['revision'])
  const gate = objectValue(match?.['gate'])
  const run = objectValue(match?.['run'])
  const selection = objectValue(match?.['selection'])
  const candidates = objectArray(match?.['candidates'])
  const selectedCandidate = candidates.find((item) => stringValue(item['id']) === selectedCandidateId)
  const featureItems = objectArray(features?.['items'])
  const missingRequiredFeatures = featureItems.filter((item) => item['requiredForMatch'] === true && item['status'] !== 'confirmed')
  const manualFiltersRef = React.useRef<JsonObject>({})
  const facetRequestRef = React.useRef(0)

  const loadFacets = React.useCallback(async (requestedFilters: JsonObject, developmentOverrideMode = developmentOverride) => {
    const requestId = ++facetRequestRef.current
    setFacetsBusy(true)
    try {
      const nextFacets = await requestItem('pbom_facets', caseId, {
        manualFiltersJson: JSON.stringify(requestedFilters),
        developmentOverride: developmentOverrideMode ? 'true' : 'false'
      })
      if (requestId !== facetRequestRef.current) return
      const accepted = objectValue(nextFacets?.['acceptedFilters']) ?? {}
      manualFiltersRef.current = accepted
      setManualFilters(accepted)
      setFacets(nextFacets)
    } finally {
      if (requestId === facetRequestRef.current) setFacetsBusy(false)
    }
  }, [caseId, developmentOverride])

  const load = React.useCallback(async () => {
    setLoading(true)
    try {
      const [nextMatch, nextFeatures] = await Promise.all([
        requestItem('pbom_match', caseId),
        requestItem('case_features', caseId)
      ])
      setMatch(nextMatch)
      setFeatures(nextFeatures)
      const persistedDevelopmentOverride = objectValue(objectValue(nextMatch?.['run'])?.['recallTrace'])?.['developmentOverride'] === true
      if (persistedDevelopmentOverride) setDevelopmentOverride(true)
      const persistedFilters = objectValue(objectValue(nextMatch?.['run'])?.['manualFilterSnapshot'])
      const requestedFilters = Object.keys(manualFiltersRef.current).length ? manualFiltersRef.current : persistedFilters ?? {}
      await loadFacets(requestedFilters, persistedDevelopmentOverride || developmentOverride)
      const nextCandidates = objectArray(nextMatch?.['candidates'])
      const selected = objectValue(nextMatch?.['selection'])
      const nextId = stringValue(selected?.['candidateId']) || stringValue(nextCandidates[0]?.['id'])
      setSelectedCandidateId((current) => nextCandidates.some((item) => stringValue(item['id']) === current) ? current : nextId)
    } finally {
      setLoading(false)
    }
  }, [caseId, loadFacets])

  const loadDetail = React.useCallback(async (candidateId: string) => {
    if (!candidateId) { setDetail(undefined); return }
    setLoadingDetail(true)
    try {
      setDetail(await requestItem('pbom_candidate', caseId, { candidateId }))
    } finally {
      setLoadingDetail(false)
    }
  }, [caseId])

  React.useEffect(() => { void load() }, [load])
  React.useEffect(() => { void loadDetail(selectedCandidateId) }, [loadDetail, selectedCandidateId])

  const refresh = async () => {
    await Promise.all([load(), props.onRefreshOverview()])
    if (selectedCandidateId) await loadDetail(selectedCandidateId)
  }

  const runMatch = async () => {
    setBusy('match')
    try {
      const result = await remoteBridge.executeAction('run_pbom_match', {
        caseId,
        expectedRevision: revision,
        changeSummary: 'Generate deterministic PBOM candidates from the locked Case Feature snapshot',
        idempotencyKey: uniqueKey('pbom-match'),
        manualFilters,
        developmentOverride
      })
      if (!actionSucceeded(result)) throw new Error('run_pbom_match')
      remoteBridge.notify('success', i18n.t('pbom.matchCompleted'))
      await props.onRefreshOverview()
      await load()
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally {
      setBusy('')
    }
  }

  const selectCandidate = async () => {
    if (!run || !selectedCandidate || justification.trim().length < 3) return
    setBusy('select')
    try {
      const result = await remoteBridge.executeAction('select_pbom_candidate', {
        caseId,
        expectedRevision: revision,
        matchRunId: stringValue(run['id']),
        candidateId: stringValue(selectedCandidate['id']),
        justification: justification.trim(),
        reasonCode: numberValue(selectedCandidate['rank']) === 1 ? 'recommended_correct' : 'better_candidate',
        changeSummary: `Select PBOM ${stringValue(objectValue(selectedCandidate['root'])?.['itemNumber'])}`,
        idempotencyKey: uniqueKey('pbom-select')
      })
      if (!actionSucceeded(result)) throw new Error('select_pbom_candidate')
      remoteBridge.notify('success', i18n.t('pbom.selectionSaved'))
      setJustification('')
      await props.onRefreshOverview()
      await load()
    } catch {
      remoteBridge.notify('error', i18n.t('workspace.actionFailed'))
    } finally {
      setBusy('')
    }
  }

  const canRun = (gate?.['canRun'] === true || developmentOverride)
    && featureItems.length > 0
    && facets?.['generationReady'] === true
  const selected = Boolean(selection)
  const runRevision = numberValue(run?.['revision'])
  const eligibleCount = candidates.filter((candidate) => candidate['eligible'] === true).length

  return <StepWorkspaceShell
    title={i18n.t('pbom.title')}
    subtitle={i18n.t('pbom.subtitle')}
    role={i18n.t('pbom.role')}
    status={selected ? i18n.t('pbom.status.selected') : run ? i18n.t('pbom.status.review') : canRun ? i18n.t('pbom.status.ready') : i18n.t('pbom.status.blocked')}
    version={runRevision ? `M${runRevision}` : 'M0'}
    extraMeta={{ label: i18n.t('pbom.algorithm'), value: stringValue(run?.['algorithmVersion']) || 'feature-contract-v1' }}
    overview={overview}
    i18n={i18n}
    refreshing={loading}
    readOnly={props.readOnly}
    onBack={props.onBack}
    onRefresh={() => void refresh()}
    actions={<Button size="sm" disabled={!canRun || selected || busy !== ''} onClick={() => void runMatch()}>
      <Icon icon={SparklesIcon} className="size-4" />{busy === 'match' ? i18n.t('workspace.processing') : run ? i18n.t('pbom.rerun') : i18n.t('pbom.run')}
    </Button>}
  >
    <PbomGate gate={gate} features={features} candidateCount={candidates.length} i18n={i18n} />
    {facets && <PbomFacetFilters
      facets={facets}
      filters={manualFilters}
      developmentOverride={developmentOverride}
      developmentOverrideAllowed={facets['developmentOverrideAllowed'] === true}
      disabled={Boolean(props.readOnly) || selected || busy !== '' || facetsBusy}
      onDevelopmentOverrideChange={(enabled) => {
        setDevelopmentOverride(enabled)
        void loadFacets(manualFiltersRef.current, enabled)
      }}
      onChange={(next) => void loadFacets(next, developmentOverride)}
      onReset={() => void loadFacets({}, developmentOverride)}
      i18n={i18n}
    />}
    {run && <RecallSummary run={run} i18n={i18n} />}

    {loading ? <LoadingBlock label={i18n.t('state.loading')} /> : !run ? <EmptyMatch
      canRun={canRun}
      gate={gate}
      features={features}
      facets={facets}
      featureCount={featureItems.length}
      missingRequiredFeatures={missingRequiredFeatures}
      i18n={i18n}
    /> : <div className="grid min-h-[610px] overflow-hidden rounded-lg border bg-card md:grid-cols-[340px_minmax(0,1fr)]">
      <aside className="border-b md:border-b-0 md:border-r">
        <div className="border-b p-4">
          <div className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">{i18n.t('pbom.candidates')}</h2><p className="mt-1 text-xs text-muted-foreground">{i18n.t('pbom.candidateSummary', { count: candidates.length, eligible: eligibleCount })}</p></div><Badge variant="outline">M{runRevision}</Badge></div>
        </div>
        <div className="max-h-[650px] space-y-2 overflow-auto p-3">
          {candidates.map((candidate) => <CandidateCard
            key={stringValue(candidate['id'])}
            candidate={candidate}
            active={stringValue(candidate['id']) === selectedCandidateId}
            selected={stringValue(selection?.['candidateId']) === stringValue(candidate['id'])}
            onClick={() => setSelectedCandidateId(stringValue(candidate['id']))}
            i18n={i18n}
          />)}
          {!candidates.length && <div className="grid min-h-48 place-items-center text-center text-sm text-muted-foreground">{i18n.t('pbom.noCandidates')}</div>}
        </div>
      </aside>

      <section className="min-w-0">
        {loadingDetail ? <LoadingBlock label={i18n.t('state.loading')} /> : detail ? <CandidateDetail
          detail={detail}
          selection={selection}
          justification={justification}
          onJustification={setJustification}
          onSelect={() => void selectCandidate()}
          developmentOverride={objectValue(run?.['recallTrace'])?.['developmentOverride'] === true}
          busy={busy !== ''}
          readOnly={props.readOnly}
          i18n={i18n}
        /> : <div className="grid min-h-[610px] place-items-center px-6 text-center text-sm text-muted-foreground">{i18n.t('pbom.selectCandidateHint')}</div>}
      </section>
    </div>}
  </StepWorkspaceShell>
}

function PbomGate({ gate, features, candidateCount, i18n }: { gate?: JsonObject; features?: JsonObject; candidateCount: number; i18n: StepWorkspaceProps['i18n'] }) {
  const issues = objectArray(features?.['validationIssues'])
  const facts = [
    { label: i18n.t('pbom.gateBaseline'), ok: Boolean(gate?.['baselineId']), value: stringValue(gate?.['baselineId']).slice(0, 8) || '—' },
    { label: i18n.t('pbom.gateSnapshot'), ok: gate?.['featureSnapshotReady'] === true, value: features ? `R${numberValue(features['revision'])}` : '—' },
    { label: i18n.t('pbom.gateFeatures'), ok: numberValue(features?.['missingRequiredForMatchCount']) === 0 && issues.every((item) => item['severity'] !== 'error'), value: `${numberValue(features?.['featureCount'])} / ${numberValue(features?.['confirmedCount'])}` },
    { label: i18n.t('pbom.gateCandidates'), ok: candidateCount > 0, value: String(candidateCount) }
  ]
  return <div className="grid overflow-hidden rounded-lg border bg-card sm:grid-cols-2 md:grid-cols-4">
    {facts.map((fact) => <div key={fact.label} className="flex items-center gap-3 border-b p-3 sm:[&:nth-child(odd)]:border-r md:border-b-0 md:border-r md:last:border-r-0">
      <div className={cn('grid size-8 shrink-0 place-items-center rounded-lg', fact.ok ? 'bg-emerald-500/10 text-emerald-700' : 'bg-muted text-muted-foreground')}>{fact.ok ? <Icon icon={CheckmarkCircle02Icon} className="size-4" /> : <Icon icon={AlertCircleIcon} className="size-4" />}</div>
      <div className="min-w-0"><p className="truncate text-xs text-muted-foreground">{fact.label}</p><p className="truncate text-sm font-medium">{fact.value}</p></div>
    </div>)}
  </div>
}

function PbomFacetFilters({ facets, filters, developmentOverride, developmentOverrideAllowed, disabled, onDevelopmentOverrideChange, onChange, onReset, i18n }: {
  facets: JsonObject
  filters: JsonObject
  developmentOverride: boolean
  developmentOverrideAllowed: boolean
  disabled: boolean
  onDevelopmentOverrideChange: (enabled: boolean) => void
  onChange: (filters: JsonObject) => void
  onReset: () => void
  i18n: StepWorkspaceProps['i18n']
}) {
  const [requiredOnly, setRequiredOnly] = React.useState(false)
  const [showAdvanced, setShowAdvanced] = React.useState(false)
  const steps = objectArray(facets['steps'])
  const cleared = objectArray(facets['clearedManualFilters'])
  const visibleSteps = steps.filter((step) => (!requiredOnly || step['requiredForMatch'] === true)
    && (showAdvanced || stringValue(step['group']) !== 'advanced'))

  const updateFilter = (step: JsonObject, token: string) => {
    const featureKey = stringValue(step['featureKey'])
    const next = { ...filters }
    if (token === '__all__') delete next[featureKey]
    else {
      const option = objectArray(step['options']).find((item) => stringValue(item['token']) === token)
      if (option && option['value'] !== undefined) next[featureKey] = option['value']
    }
    onChange(next)
  }

  const updateDirectFilter = (step: JsonObject, value: string | number | null) => {
    const featureKey = stringValue(step['featureKey'])
    const next = { ...filters }
    if (value === null || value === '') delete next[featureKey]
    else next[featureKey] = value
    onChange(next)
  }

  return <section className="rounded-lg border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b p-3">
      <div className="flex items-center gap-2">
        <div className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary"><Icon icon={SlidersHorizontalIcon} className="size-4" /></div>
        <div><h2 className="text-sm font-semibold">{i18n.t('pbom.facetsTitle')}</h2><p className="text-xs text-muted-foreground">{i18n.t('pbom.facetsHint')}</p></div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {developmentOverrideAllowed && <label className={cn('flex items-center gap-2 rounded-md border px-2 py-1.5', developmentOverride && 'border-amber-500/50 bg-amber-500/10 text-amber-800')}>
          <Checkbox checked={developmentOverride} disabled={disabled} onCheckedChange={(checked) => onDevelopmentOverrideChange(checked === true)} />
          <Icon icon={FlaskConicalIcon} className="size-3.5" />{i18n.t('pbom.developmentOverride')}
        </label>}
        <label className="flex items-center gap-2"><Checkbox checked={requiredOnly} onCheckedChange={(checked) => setRequiredOnly(checked === true)} />{i18n.t('pbom.requiredOnly')}</label>
        <label className="flex items-center gap-2"><Checkbox checked={showAdvanced} onCheckedChange={(checked) => setShowAdvanced(checked === true)} />{i18n.t('pbom.showAdvanced')}</label>
        <Button size="sm" variant="outline" disabled={disabled || !Object.keys(filters).length} onClick={onReset}><Icon icon={FilterRemoveIcon} className="size-4" />{i18n.t('pbom.resetFilters')}</Button>
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-3 py-2 text-xs">
      <Badge variant="secondary">{i18n.t('pbom.facetsTotal', { count: numberValue(facets['totalPbomCount']) })}</Badge>
      <Badge variant="outline">{i18n.t('pbom.facetsEligible', { count: numberValue(facets['baselineEligiblePbomCount']) })}</Badge>
      {developmentOverride && <Badge variant="outline" className="border-amber-500/50 text-amber-800">{i18n.t('pbom.facetsTestWorkingSet', { count: numberValue(facets['workingSetPbomCount']) })}</Badge>}
      <Badge className="bg-primary">{i18n.t('pbom.facetsRemaining', { count: numberValue(facets['remainingPbomCount']) })}</Badge>
      <span className="ml-auto text-muted-foreground">{i18n.t('pbom.facetsContract')} · {stringValue(facets['contractVersion'])}</span>
    </div>
    {developmentOverride && <div className="mx-3 mt-3 flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-900">
      <Icon icon={FlaskConicalIcon} className="mt-0.5 size-4 shrink-0" />
      <div><p className="font-semibold">{i18n.t('pbom.developmentOverrideActive')}</p><p className="mt-1 opacity-80">{i18n.t('pbom.developmentOverrideHint')}</p></div>
    </div>}
    <div className="grid gap-3 p-3 md:grid-cols-3">
      {visibleSteps.map((step, index) => {
        const featureKey = stringValue(step['featureKey'])
        const locked = step['locked'] === true
        const selectedToken = stringValue(step['selectedToken']) || '__all__'
        const options = objectArray(step['options'])
        const source = stringValue(step['source'])
        const developmentOverrideAvailable = step['developmentOverrideAvailable'] === true
        const selectedValue = step['selectedValue']
        const widget = stringValue(step['widget'])
        const usesDirectInput = !locked && (options.length === 0 || widget === 'text' || widget === 'number_range')
        return <div key={featureKey} className={cn(
          'rounded-lg border p-3',
          source === 'manual' && 'border-primary/40 bg-primary/5',
          source === 'development_override' && 'border-amber-500/50 bg-amber-500/5',
          locked && 'bg-muted/30'
        )}>
          <div className="mb-2 flex items-start justify-between gap-2">
            <div className="min-w-0"><p className="truncate text-sm font-medium">{index + 1}. {stringValue(step['featureName']) || featureKey}</p><p className="truncate font-mono text-[10px] text-muted-foreground">{featureKey}</p></div>
            <div className="flex shrink-0 gap-1">{step['requiredForMatch'] === true && <Badge variant="outline" className="text-[9px]">{i18n.t('pbom.required')}</Badge>}{locked && <Badge variant="secondary" className="gap-1 text-[9px]"><Icon icon={LockKeyholeIcon} className="size-3" />{i18n.t('pbom.baselineLocked')}</Badge>}{developmentOverrideAvailable && <Badge variant="outline" className="gap-1 border-amber-500/50 text-[9px] text-amber-800"><Icon icon={FlaskConicalIcon} className="size-3" />{i18n.t('pbom.testOverride')}</Badge>}</div>
          </div>
          {locked ? <div className="flex min-h-9 items-center rounded-md border bg-background px-3 text-sm text-muted-foreground">
            {selectedValue === null || selectedValue === undefined ? i18n.t('pbom.baselineMissing') : displayValue(selectedValue)}
          </div> : usesDirectInput ? <FacetDirectInput
            value={selectedValue}
            numeric={stringValue(step['valueType']) === 'number' || widget === 'number_range'}
            disabled={disabled}
            placeholder={developmentOverrideAvailable ? i18n.t('pbom.enterTestValue') : i18n.t('pbom.enterFacetValue')}
            onCommit={(value) => updateDirectFilter(step, value)}
          /> : <Select value={selectedToken} disabled={disabled} onValueChange={(value) => updateFilter(step, value)}>
            <SelectTrigger className="w-full"><SelectValue placeholder={i18n.t('pbom.selectFacet')} /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{developmentOverrideAvailable ? i18n.t('pbom.selectTestValue') : i18n.t('pbom.anyValue')}</SelectItem>
              {options.map((option) => <SelectItem key={stringValue(option['token'])} value={stringValue(option['token'])} disabled={option['available'] !== true}>
                {stringValue(option['label'])} · {numberValue(option['count'])}{developmentOverrideAvailable && numberValue(option['count']) === 0 ? ` · ${i18n.t('pbom.testValue')}` : ''}{option['recommended'] === true ? ` · ${i18n.t('pbom.recommended')}` : ''}
              </SelectItem>)}
            </SelectContent>
          </Select>}
          <div className="mt-2 flex items-center justify-between text-[10px] text-muted-foreground"><span>{i18n.t(`pbom.group.${stringValue(step['group'])}` as never)}</span><span>{numberValue(step['remainingBefore'])} → {numberValue(step['remainingAfter'])}</span></div>
        </div>
      })}
    </div>
    {!visibleSteps.length && <div className="p-6 text-center text-sm text-muted-foreground">{i18n.t('pbom.noVisibleFacets')}</div>}
    {cleared.length > 0 && <div className="mx-3 mb-3 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-xs"><Icon icon={AlertCircleIcon} className="mt-0.5 size-3.5 shrink-0" /><span>{i18n.t('pbom.filtersCleared', { count: cleared.length })}</span></div>}
  </section>
}

function FacetDirectInput({ value, numeric, disabled, placeholder, onCommit }: {
  value: unknown
  numeric: boolean
  disabled: boolean
  placeholder: string
  onCommit: (value: string | number | null) => void
}) {
  const persistedValue = value === null || value === undefined ? '' : String(value)
  const [draft, setDraft] = React.useState(persistedValue)
  React.useEffect(() => setDraft(persistedValue), [persistedValue])

  const commit = () => {
    const trimmed = draft.trim()
    if (!trimmed) {
      if (persistedValue) onCommit(null)
      return
    }
    if (trimmed === persistedValue) return
    if (numeric) {
      const parsed = Number(trimmed)
      if (Number.isFinite(parsed)) onCommit(parsed)
      return
    }
    onCommit(trimmed)
  }

  return <Input
    value={draft}
    type={numeric ? 'number' : 'text'}
    disabled={disabled}
    placeholder={placeholder}
    onChange={(event) => setDraft(event.target.value)}
    onBlur={commit}
    onKeyDown={(event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.currentTarget.blur()
      }
    }}
  />
}

function EmptyMatch({ canRun, gate, features, facets, featureCount, missingRequiredFeatures, i18n }: {
  canRun: boolean
  gate?: JsonObject
  features?: JsonObject
  facets?: JsonObject
  featureCount: number
  missingRequiredFeatures: JsonObject[]
  i18n: StepWorkspaceProps['i18n']
}) {
  const message = pbomReadinessMessage({ gate, features, facets, featureCount, i18n })
  return <div className={cn('flex items-start gap-3 rounded-lg border p-4', !canRun && 'border-amber-500/40 bg-amber-500/5')}>
    {canRun ? <Icon icon={SearchCheckIcon} className="mt-0.5 size-4 shrink-0" /> : <Icon icon={AlertCircleIcon} className="mt-0.5 size-4 shrink-0" />}
    <div className="min-w-0">
      <h3 className="font-semibold">{canRun ? i18n.t('pbom.readyTitle') : message.title}</h3>
      <p className="mt-1 text-sm text-muted-foreground">{canRun ? i18n.t('pbom.readyDescription') : message.description}</p>
      {!canRun && missingRequiredFeatures.length > 0 && <div className="mt-3">
        <p className="text-xs font-medium">{i18n.t('pbom.missingRequiredFeatures', { count: missingRequiredFeatures.length })}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{missingRequiredFeatures.map((item) => <Badge key={`${stringValue(item['scopeId'])}:${stringValue(item['featureKey'])}`} variant="outline" className="border-amber-500/40 bg-background font-mono text-[11px]">
          {stringValue(item['featureName']) || stringValue(item['featureKey'])} · {stringValue(item['featureKey'])}
        </Badge>)}</div>
        <p className="mt-2 text-xs text-muted-foreground">{i18n.t('pbom.resolveMissingFeatures')}</p>
      </div>}
    </div>
  </div>
}

function pbomReadinessMessage({ gate, features, facets, featureCount, i18n }: {
  gate?: JsonObject
  features?: JsonObject
  facets?: JsonObject
  featureCount: number
  i18n: StepWorkspaceProps['i18n']
}) {
  const missingRequiredCount = numberValue(features?.['missingRequiredForMatchCount'] ?? gate?.['missingRequiredForMatchCount'])
  const featureErrorCount = numberValue(gate?.['featureErrorCount'])
  const superBomVersion = stringValue(features?.['superBomVersion']) || i18n.t('pbom.unknownSuperBomVersion')

  if (!gate?.['baselineId']) return {
    title: i18n.t('pbom.reason.baselineMissingTitle'),
    description: i18n.t('pbom.reason.baselineMissingDescription')
  }
  if (gate['featureSnapshotReady'] !== true || !features) return {
    title: i18n.t('pbom.reason.snapshotMissingTitle'),
    description: i18n.t('pbom.reason.snapshotMissingDescription')
  }
  if (featureCount === 0) return {
    title: i18n.t('pbom.reason.snapshotEmptyTitle'),
    description: i18n.t('pbom.reason.snapshotEmptyDescription')
  }
  if (missingRequiredCount > 0) return {
    title: i18n.t('pbom.reason.requiredFeaturesMissingTitle'),
    description: i18n.t('pbom.reason.requiredFeaturesMissingDescription', { count: missingRequiredCount })
  }
  if (featureErrorCount > 0) return {
    title: i18n.t('pbom.reason.featureErrorsTitle'),
    description: i18n.t('pbom.reason.featureErrorsDescription', { count: featureErrorCount })
  }
  if (facets && numberValue(facets['totalPbomCount']) === 0) return {
    title: i18n.t('pbom.reason.noActivePbomTitle', { version: superBomVersion }),
    description: i18n.t('pbom.reason.noActivePbomDescription', { version: superBomVersion })
  }
  if (facets && numberValue(facets['baselineEligiblePbomCount']) === 0) return {
    title: i18n.t('pbom.reason.noEligiblePbomTitle'),
    description: i18n.t('pbom.reason.noEligiblePbomDescription', {
      count: numberValue(facets['totalPbomCount']),
      version: superBomVersion
    })
  }
  if (facets && numberValue(facets['remainingPbomCount']) === 0) return {
    title: i18n.t('pbom.reason.filtersExcludeAllTitle'),
    description: i18n.t('pbom.reason.filtersExcludeAllDescription')
  }
  if (stringValue(gate?.['stage']) !== 'baseline_locked') return {
    title: i18n.t('pbom.reason.stageNotReadyTitle'),
    description: i18n.t('pbom.reason.stageNotReadyDescription', { stage: stringValue(gate?.['stage']) || '—' })
  }
  return {
    title: i18n.t('pbom.blockedTitle'),
    description: i18n.t('pbom.blockedDescription')
  }
}

function CandidateCard({ candidate, active, selected, onClick, i18n }: { candidate: JsonObject; active: boolean; selected: boolean; onClick: () => void; i18n: StepWorkspaceProps['i18n'] }) {
  const root = objectValue(candidate['root'])
  const score = numberValue(candidate['score'])
  const providers = stringArray(candidate['recallProviders'])
  return <button type="button" onClick={onClick} className={cn('w-full rounded-lg border p-3 text-left transition-colors', active ? 'border-primary bg-primary/5' : 'hover:bg-muted/40', selected && 'border-emerald-500/40 bg-emerald-500/5')}>
    <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-semibold">#{numberValue(candidate['rank'])} · {stringValue(root?.['itemNumber'])}</p><p className="mt-1 truncate text-xs text-muted-foreground">{stringValue(root?.['name'])}</p></div><StatusBadge label={selected ? i18n.t('pbom.selected') : candidate['eligible'] === true ? i18n.t(`pbom.decision.${stringValue(candidate['decision']) || 'review'}` as never) : i18n.t('pbom.ineligible')} tone={selected ? 'success' : candidate['eligible'] === true ? 'neutral' : 'danger'} /></div>
    <div className="mt-3 flex items-center gap-3"><Progress value={Math.round(score * 100)} className="h-1.5 flex-1" /><span className="text-xs font-semibold tabular-nums">{i18n.formatPercent(score)}</span></div>
    <div className="mt-2 flex flex-wrap gap-1">{providers.map((provider) => <Badge key={provider} variant="secondary" className="px-1.5 py-0 text-[9px]">{i18n.t(`pbom.provider.${provider}` as never)}</Badge>)}</div>
    <p className="mt-2 text-[11px] text-muted-foreground">{i18n.t('pbom.diffSummary', { matched: numberValue(candidate['matchedCount']), mismatch: numberValue(candidate['mismatchCount']), missing: numberValue(candidate['missingCount']) })}</p>
  </button>
}

function CandidateDetail({ detail, selection, justification, onJustification, onSelect, developmentOverride, busy, readOnly = false, i18n }: { detail: JsonObject; selection?: JsonObject; justification: string; onJustification: (value: string) => void; onSelect: () => void; developmentOverride: boolean; busy: boolean; readOnly?: boolean; i18n: StepWorkspaceProps['i18n'] }) {
  const candidate = objectValue(detail['candidate']) ?? {}
  const root = objectValue(detail['root']) ?? {}
  const features = objectArray(detail['features'])
  const nodes = objectArray(detail['nodes'])
  const differences = objectArray(candidate['differences'])
  const recallEvidence = objectArray(candidate['recallEvidence'])
  const isSelected = stringValue(selection?.['candidateId']) === stringValue(candidate['id'])
  const eligible = candidate['eligible'] === true || developmentOverride
  return <div>
    <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
      <div><div className="flex items-center gap-2"><h2 className="text-lg font-semibold">{stringValue(root['itemNumber'])} · {stringValue(root['name'])}</h2>{isSelected && <Badge className="bg-emerald-600">{i18n.t('pbom.selected')}</Badge>}</div><p className="mt-1 text-xs text-muted-foreground">{i18n.t('pbom.sourceVersion', { source: stringValue(root['sourceSystem']) || stringValue(root['sourceType']), version: stringValue(root['version']), revision: numberValue(root['revision']) })}</p></div>
      <div className="grid grid-cols-2 gap-2 text-right"><Metric label={i18n.t('pbom.score')} value={i18n.formatPercent(numberValue(candidate['score']))} /><Metric label={i18n.t('pbom.confidence')} value={i18n.formatPercent(numberValue(candidate['confidence']))} /></div>
    </div>
    <Tabs defaultValue="differences" className="p-4">
      <TabsList><TabsTrigger value="differences"><Icon icon={GitCompareArrowsIcon} className="size-4" />{i18n.t('pbom.differences')} · {differences.length}</TabsTrigger><TabsTrigger value="recall"><Icon icon={DatabaseIcon} className="size-4" />{i18n.t('pbom.recallEvidence')} · {recallEvidence.length}</TabsTrigger><TabsTrigger value="features"><Icon icon={BoxesIcon} className="size-4" />{i18n.t('pbom.features')} · {features.length}</TabsTrigger><TabsTrigger value="structure"><Icon icon={ListTreeIcon} className="size-4" />{i18n.t('pbom.structure')} · {nodes.length}</TabsTrigger></TabsList>
      <TabsContent value="differences"><DifferenceTable differences={differences} i18n={i18n} /></TabsContent>
      <TabsContent value="recall"><RecallEvidence candidate={candidate} i18n={i18n} /></TabsContent>
      <TabsContent value="features"><FeatureTable items={features} i18n={i18n} /></TabsContent>
      <TabsContent value="structure"><StructureTable items={nodes} i18n={i18n} /></TabsContent>
    </Tabs>
    {(isSelected || !readOnly) && <div className="border-t bg-muted/20 p-4">
      {isSelected ? <div className="flex items-start gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4"><Icon icon={ShieldCheckIcon} className="mt-0.5 size-4 shrink-0" /><div><h3 className="font-semibold">{i18n.t('pbom.selectionLocked')}</h3><p className="mt-1 text-sm text-muted-foreground">{stringValue(selection?.['justification'])}</p></div></div>
        : <div className="space-y-3">{developmentOverride && <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-900"><Icon icon={FlaskConicalIcon} className="mt-0.5 size-4 shrink-0" /><span>{i18n.t('pbom.developmentSelectionHint')}</span></div>}<div><h3 className="font-semibold">{i18n.t('pbom.humanGate')}</h3><p className="mt-1 text-xs text-muted-foreground">{i18n.t('pbom.humanGateHint')}</p></div><Textarea value={justification} onChange={(event) => onJustification(event.target.value)} placeholder={i18n.t('pbom.justificationPlaceholder')} disabled={!eligible || busy} /><AlertDialog><AlertDialogTrigger asChild><Button disabled={!eligible || justification.trim().length < 3 || busy}><Icon icon={ShieldCheckIcon} className="size-4" />{i18n.t('pbom.select')}</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{i18n.t('pbom.selectTitle')}</AlertDialogTitle><AlertDialogDescription>{developmentOverride ? i18n.t('pbom.developmentSelectDescription') : i18n.t('pbom.selectDescription')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{i18n.t('actions.cancel')}</AlertDialogCancel><AlertDialogAction onClick={onSelect}>{i18n.t('pbom.confirmSelect')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>{!eligible && <p className="text-xs text-destructive">{i18n.t('pbom.ineligibleHint')}</p>}</div>}
    </div>}
  </div>
}

function DifferenceTable({ differences, i18n }: { differences: JsonObject[]; i18n: StepWorkspaceProps['i18n'] }) {
  if (!differences.length) return <div className="grid min-h-40 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">{i18n.t('pbom.noDifferences')}</div>
  return <div className="max-h-[390px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>{i18n.t('pbom.feature')}</TableHead><TableHead>{i18n.t('pbom.caseValue')}</TableHead><TableHead>{i18n.t('pbom.candidateValue')}</TableHead><TableHead>{i18n.t('workspace.status')}</TableHead></TableRow></TableHeader><TableBody>{differences.map((item, index) => <TableRow key={`${stringValue(item['featureKey'])}-${index}`}><TableCell><p className="font-medium">{stringValue(item['featureName']) || stringValue(item['featureKey'])}</p><p className="text-xs text-muted-foreground">{stringValue(item['featureKey'])}</p></TableCell><TableCell>{displayValue(item['caseValue'])}</TableCell><TableCell>{displayValue(item['candidateValue'])}</TableCell><TableCell><StatusBadge label={item['blocking'] === true ? i18n.t('pbom.blocking') : i18n.t(`pbom.difference.${stringValue(item['type']) || 'mismatch'}` as never)} tone={item['blocking'] === true ? 'danger' : 'warning'} /></TableCell></TableRow>)}</TableBody></Table></div>
}

function FeatureTable({ items, i18n }: { items: JsonObject[]; i18n: StepWorkspaceProps['i18n'] }) {
  return <div className="max-h-[390px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>{i18n.t('pbom.feature')}</TableHead><TableHead>{i18n.t('pbom.candidateValue')}</TableHead><TableHead>{i18n.t('pbom.unit')}</TableHead></TableRow></TableHeader><TableBody>{items.map((item) => <TableRow key={stringValue(item['featureKey'])}><TableCell><p className="font-medium">{stringValue(item['featureName'])}</p><p className="text-xs text-muted-foreground">{stringValue(item['featureKey'])}</p></TableCell><TableCell>{displayValue(item['normalizedValue'])}</TableCell><TableCell>{stringValue(item['unit']) || '—'}</TableCell></TableRow>)}</TableBody></Table></div>
}

function StructureTable({ items, i18n }: { items: JsonObject[]; i18n: StepWorkspaceProps['i18n'] }) {
  return <div className="max-h-[390px] overflow-auto rounded-lg border"><Table><TableHeader><TableRow><TableHead>{i18n.t('pbom.level')}</TableHead><TableHead>{i18n.t('pbom.item')}</TableHead><TableHead>{i18n.t('pbom.name')}</TableHead><TableHead>{i18n.t('pbom.quantity')}</TableHead></TableRow></TableHeader><TableBody>{items.map((item) => <TableRow key={stringValue(item['nodeKey'])}><TableCell>{numberValue(item['level'])}</TableCell><TableCell className="font-mono text-xs">{stringValue(item['itemNumber'])}</TableCell><TableCell>{stringValue(item['name'])}</TableCell><TableCell>{numberValue(item['quantity'])} {stringValue(item['unit'])}</TableCell></TableRow>)}</TableBody></Table></div>
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-md border bg-card px-3 py-2"><p className="text-[10px] text-muted-foreground">{label}</p><p className="text-sm font-semibold tabular-nums">{value}</p></div>
}

function RecallSummary({ run, i18n }: { run: JsonObject; i18n: StepWorkspaceProps['i18n'] }) {
  const providers = stringArray(run['recallProviders'])
  const warnings = stringArray(run['recallWarnings'])
  const trace = objectValue(run['recallTrace']) ?? {}
  return <div className="rounded-lg border bg-card p-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2"><Icon icon={TagsIcon} className="size-4" /><div><p className="text-sm font-semibold">{i18n.t('pbom.recallCoverage')}</p><p className="text-xs text-muted-foreground">{i18n.t('pbom.recallCoverageHint')}</p></div></div>
      <div className="flex flex-wrap gap-1.5">{providers.map((provider) => <Badge key={provider} variant="outline">{i18n.t(`pbom.provider.${provider}` as never)}</Badge>)}<Badge variant="secondary">{stringValue(run['retrievalMode']) || i18n.t('pbom.notAvailable')}</Badge></div>
    </div>
    <div className="mt-3 grid gap-2 sm:grid-cols-3"><Metric label={i18n.t('pbom.indexedProjections')} value={String(numberValue(trace['indexedRootCount']))} /><Metric label={i18n.t('pbom.reusedProjections')} value={String(numberValue(trace['unchangedProjectionCount']))} /><Metric label={i18n.t('pbom.vectorHits')} value={String(numberValue(trace['knowledgebaseHitCount']))} /></div>
    {warnings.length > 0 && <div className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/5 p-2"><p className="flex items-center gap-1.5 text-xs font-medium"><Icon icon={AlertCircleIcon} className="size-3.5" />{i18n.t('pbom.degradedWarnings')}</p><ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-muted-foreground">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div>}
  </div>
}

function RecallEvidence({ candidate, i18n }: { candidate: JsonObject; i18n: StepWorkspaceProps['i18n'] }) {
  const providers = stringArray(candidate['recallProviders'])
  const evidence = objectArray(candidate['recallEvidence'])
  const breakdown = objectValue(candidate['scoreBreakdown']) ?? {}
  const providerScores = objectValue(breakdown['providerScores']) ?? {}
  return <div className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-3">{providers.map((provider) => <Metric key={provider} label={i18n.t(`pbom.provider.${provider}` as never)} value={i18n.formatPercent(numberValue(providerScores[provider]))} />)}</div>
    {!evidence.length ? <div className="grid min-h-40 place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">{i18n.t('pbom.noRecallEvidence')}</div> : <div className="max-h-[350px] space-y-2 overflow-auto">{evidence.map((item, index) => <div key={`${stringValue(item['type'])}-${index}`} className="rounded-lg border p-3"><div className="flex items-center justify-between gap-2"><Badge variant="outline">{stringValue(item['chunkType']) || stringValue(item['type'])}</Badge><span className="text-xs font-semibold tabular-nums">{item['score'] === undefined ? '' : i18n.formatPercent(numberValue(item['score']))}</span></div>{stringValue(item['excerpt']) && <p className="mt-2 line-clamp-4 text-xs leading-5 text-muted-foreground">{stringValue(item['excerpt'])}</p>}{stringArray(item['matchedTerms']).length > 0 && <p className="mt-2 text-xs text-muted-foreground">{stringArray(item['matchedTerms']).join(' · ')}</p>}</div>)}</div>}
  </div>
}

function stringArray(value: JsonObject[string]) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : []
}

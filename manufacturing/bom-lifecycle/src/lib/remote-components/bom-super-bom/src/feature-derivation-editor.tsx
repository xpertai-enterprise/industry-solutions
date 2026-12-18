import * as React from 'react'
import {
  Add01Icon,
  Delete02Icon,
  Download01Icon,
  Loading02Icon,
  PencilIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { asBidirectionalMapping, evaluateFeatureDerivations, featureDerivationInputKeys, featureDerivationSchema, isBidirectional, standardConversion, type FeatureDerivation, type BidirectionalMapping, type DerivationResult } from '../../../domain/feature-derivation'
import { getSuperBomFeatures, superBomModelSchema } from '../../../domain/super-bom-model'
import { createTerminologyValueNormalizer } from '../../../domain/super-bom-terminology'
import type { SuperBomFeature } from '../../../domain/super-bom-characteristics'
import { remoteBridge, objectValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { actionResponseMessage } from './extraction-rule-view'
import { exportFeatureRulesExcel, importFeatureRulesExcel, FEATURE_RULE_FILE_BYTES } from './feature-derivation-excel'

type Condition = { featureKey: string; operator: 'eq' | 'in' | 'gte' | 'lte' | 'exists'; value: string }
type Draft = {
  id: string; name: string; kind: BidirectionalMapping['kind']; source: string; target: string; active: boolean;
  mappings: { from: string; to: string }[]; sourceUnit: string; targetUnit: string; factor: string; offset: string;
  decimals: number; reverseDecimals: number; prompt: string; rationale: string; evidenceIds: string[]; conditions: Condition[]
}
const draftFor = (saved?: FeatureDerivation): Draft => {
  const rule = saved ? asBidirectionalMapping(saved) : undefined
  return {
    id: rule?.id ?? crypto.randomUUID(), name: rule?.name ?? '', kind: rule?.kind ?? 'value_mapping', source: rule?.sourceAssignmentRef ?? '', target: rule?.targetAssignmentRef ?? '', active: rule?.active ?? true,
    mappings: rule?.kind === 'value_mapping' ? rule.mappings.map(m => ({ from: String(m.from), to: String(m.to) })) : [{ from: '', to: '' }],
    sourceUnit: rule?.kind === 'numeric_mapping' ? rule.sourceUnit : '', targetUnit: rule?.kind === 'numeric_mapping' ? rule.targetUnit : '',
    factor: rule?.kind === 'numeric_mapping' ? String(rule.factor) : '', offset: rule?.kind === 'numeric_mapping' ? String(rule.offset) : '0',
    decimals: rule?.kind === 'numeric_mapping' ? rule.decimals : 2, reverseDecimals: rule?.kind === 'numeric_mapping' ? rule.reverseDecimals : 2,
    prompt: rule?.prompt ?? '', rationale: rule?.rationale ?? '', evidenceIds: rule?.evidenceIds ?? [],
    conditions: rule?.applicability?.all.map(c => ({ featureKey: c.featureKey, operator: c.operator, value: c.value === undefined ? '' : Array.isArray(c.value) ? c.value.join(', ') : String(c.value) })) ?? []
  }
}
function scalar(value: string, feature?: SuperBomFeature) {
  if (feature?.valueType === 'number') {
    if (!value.trim() || !Number.isFinite(Number(value))) throw new Error('请输入有效数字 / Enter a number')
    return Number(value)
  }
  if (feature?.valueType === 'boolean') {
    if (!['true', 'false'].includes(value)) throw new Error('布尔值请填写 true 或 false / Enter true or false')
    return value === 'true'
  }
  return value
}
function toRule(draft: Draft, features: SuperBomFeature[]) {
  const base = { id: draft.id, name: draft.name, kind: draft.kind, sourceAssignmentRef: draft.source, targetAssignmentRef: draft.target, active: draft.active, bidirectional: true,
    rationale: draft.rationale, evidenceIds: draft.evidenceIds, ...(draft.prompt.trim() ? { prompt: draft.prompt.trim() } : {}),
    ...(draft.conditions.length ? { applicability: { all: draft.conditions.map(c => ({ featureKey: c.featureKey, operator: c.operator,
      ...(c.operator === 'exists' ? {} : { value: c.operator === 'in' ? c.value.split(/[,，]/).map(v => scalar(v.trim(), features.find(f => f.key === c.featureKey))) : scalar(c.value, features.find(f => f.key === c.featureKey)) }) })) } } : {}) }
  if (draft.kind === 'numeric_mapping' && (!draft.factor.trim() || !draft.offset.trim())) throw new Error('请填写换算系数和偏移量 / Enter a factor and offset')
  return featureDerivationSchema.parse(draft.kind === 'value_mapping' ? { ...base, mappings: draft.mappings.map(m => ({ from: scalar(m.from, features.find(f => f.key === draft.source)), to: scalar(m.to, features.find(f => f.key === draft.target)) })) }
    : { ...base, sourceUnit: draft.sourceUnit, targetUnit: draft.targetUnit, factor: Number(draft.factor), offset: Number(draft.offset), decimals: draft.decimals, reverseDecimals: draft.reverseDecimals })
}
const statusText: Record<DerivationResult['status'], [string, string]> = {
  derived: ['可推导', 'Derived'], consistent: ['两侧一致', 'Consistent'], source_missing: ['这一侧未填值', 'No input on this side'], source_conflict: ['来源值冲突，待确认', 'Conflicting inputs; review needed'],
  condition_unresolved: ['适用条件待确认', 'Conditions unresolved'], inapplicable: ['不满足适用条件', 'Not applicable'], unmapped: ['未配置对应关系，待确认', 'No mapping; review needed'],
  ambiguous: ['对应结果不唯一，待确认', 'Ambiguous mapping; review needed'], invalid_input: ['来源值或单位不符合规则', 'Invalid input or unit'], invalid_output: ['结果不满足目标取值约束，待确认', 'Result violates target constraints']
}

type Props = { model: JsonObject; versionId: string; revision: number; editable: boolean; onChange: (value: JsonObject) => void; onDirty: (dirty: boolean) => void; locale: string }
export function FeatureDerivationEditor({ model, versionId, revision, editable, onChange, onDirty, locale }: Props) {
  const en = locale.startsWith('en'), text = (zh: string, english: string) => en ? english : zh
  const parsed = superBomModelSchema.safeParse(model)
  const features = parsed.success ? getSuperBomFeatures(parsed.data).filter(f => f.ownerKind === 'root') : []
  const rules = parsed.success ? parsed.data.featureDerivations ?? [] : []
  const [draft, setDraft] = React.useState<Draft>(), [error, setError] = React.useState(''), [sample, setSample] = React.useState<Record<string, string>>({}), [preview, setPreview] = React.useState<string[]>([])
  const [generating, setGenerating] = React.useState(false), [generated, setGenerated] = React.useState(false), generation = React.useRef(0)
  const [importing, setImporting] = React.useState(false), [importStatus, setImportStatus] = React.useState('')
  const fileInput = React.useRef<HTMLInputElement>(null), mounted = React.useRef(true)
  const current = React.useRef({ model, versionId, revision, editable })
  current.current = { model, versionId, revision, editable }
  React.useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  React.useEffect(() => { setImportStatus(''); setError('') }, [versionId])
  React.useEffect(() => () => { generation.current++ }, [])
  const label = (key: string) => features.find(f => f.key === key)?.name ?? key
  const update = (patch: Partial<Draft>) => {
    setDraft(current => {
      if (!current) return current
      const next = { ...current, ...patch }
      if ('sourceUnit' in patch || 'targetUnit' in patch) {
        const standard = standardConversion(next.sourceUnit, next.targetUnit)
        if (standard) { next.factor = String(standard.factor); next.offset = String(standard.offset) }
      }
      return next
    })
    onDirty(true); setError(''); setPreview([]); setGenerated(false)
  }
  const close = () => { generation.current++; setGenerating(false); setGenerated(false); setDraft(undefined); onDirty(false); setError(''); setPreview([]); setSample({}) }
  const open = (rule?: FeatureDerivation) => { setDraft(draftFor(rule)); setError(''); setPreview([]); setSample({}); setGenerated(false) }
  const commit = (next: FeatureDerivation[]) => {
    const result = superBomModelSchema.safeParse({ ...model, featureDerivations: next })
    if (!result.success) { setError(result.error.issues.map(i => i.message).join('；')); return false }
    onChange({ ...model, featureDerivations: next as JsonObject[] }); return true
  }
  const validateDraft = () => {
    if (!draft) throw new Error('Rule required')
    const saved = rules.find(r => r.id === draft.id)
    if (!editable && saved) return saved
    const rule = toRule(draft, features)
    const result = superBomModelSchema.safeParse({ ...model, featureDerivations: [...rules.filter(r => r.id !== rule.id), rule] })
    if (!result.success) throw new Error(result.error.issues.map(i => i.message).join('；'))
    return rule
  }
  const save = (event: React.FormEvent) => { event.preventDefault(); try { const rule = validateDraft(); if (commit([...rules.filter(r => r.id !== rule.id), rule])) close() } catch (e) { setError(e instanceof Error ? e.message : String(e)) } }
  const test = () => {
    try {
      const rule = validateDraft(), keys = featureDerivationInputKeys(rule, features)
      const terminology = parsed.success ? parsed.data.terminology : []
      const normalizeTerm = createTerminologyValueNormalizer(terminology)
      const observations = keys.filter(key => sample[key]?.trim()).map(key => ({ featureKey: key, value: scalar(sample[key], features.find(f => f.key === key)),
        ...(rule.kind === 'numeric_mapping' && [rule.sourceAssignmentRef, rule.targetAssignmentRef].includes(key) ? { unit: key === rule.sourceAssignmentRef ? rule.sourceUnit : rule.targetUnit } : {}) }))
      setPreview(evaluateFeatureDerivations([{ ...rule, active: true }], features, observations, terminology).map(result => {
        const normalize = rule.kind === 'value_mapping' || rule.kind === 'rotation_plate' ? normalizeTerm : (value: typeof observations[number]['value']) => value
        const mismatch = result.status === 'derived' && observations.some(o => o.featureKey === result.targetFeatureKey && normalize(o.value) !== normalize(result.value))
        return `${label(result.sourceFeatureKey)} → ${label(result.targetFeatureKey)}：${mismatch ? text('与已填值冲突，待确认', 'Conflicts with entered value') : statusText[result.status][en ? 1 : 0]}${result.status === 'derived' ? ` · ${result.value} ${result.unit ?? ''}` : ''}`
      })); setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setPreview([]) }
  }
  const generate = async () => {
    if (!draft || !parsed.success) return
    const sequence = ++generation.current
    setGenerating(true); setError(''); setGenerated(false)
    try {
      const response = await remoteBridge.executeAction('generate_feature_mapping', { versionId, expectedRevision: revision, model,
        id: draft.id, sourceAssignmentRef: draft.source, targetAssignmentRef: draft.target, kind: draft.kind, prompt: draft.prompt,
        sourceUnit: draft.sourceUnit, targetUnit: draft.targetUnit, decimals: draft.decimals, reverseDecimals: draft.reverseDecimals }, {}, 75_000)
      if (sequence !== generation.current) return
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, text('生成失败', 'Generation failed')))
      const rule = featureDerivationSchema.parse(objectValue(response['data'])?.['rule'])
      const next = draftFor(rule)
      setDraft({ ...next, active: draft.active, conditions: draft.conditions, evidenceIds: draft.evidenceIds, rationale: draft.rationale || next.rationale })
      setPreview([]); setGenerated(true); onDirty(true)
    } catch (e) { if (sequence === generation.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { if (sequence === generation.current) setGenerating(false) }
  }
  const download = (template: boolean) => {
    if (!parsed.success) return
    try {
      const bytes = exportFeatureRulesExcel(parsed.data, template)
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const link = document.createElement('a')
      link.href = url; link.download = template ? '特征规则模板.xlsx' : `特征规则-${versionId}.xlsx`; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = ''
    if (!file || !editable || !parsed.success || importing || draft) return
    setImporting(true); setError(''); setImportStatus('')
    try {
      if (file.size > FEATURE_RULE_FILE_BYTES) throw new Error(text('文件超过 10 MiB，请分批导入', 'File exceeds 10 MiB. Split it before importing.'))
      const bytes = await file.arrayBuffer()
      if (!mounted.current) return
      if (current.current.model !== model || current.current.versionId !== versionId || current.current.revision !== revision || !current.current.editable) {
        throw new Error(text('读取文件期间模型或版本已改变，请重新导入。', 'The model or version changed while reading the file. Import it again.'))
      }
      const result = importFeatureRulesExcel(bytes, parsed.data)
      if (result.added + result.updated) onChange({ ...model, ...result.model } as JsonObject)
      setImportStatus(result.added + result.updated
        ? text(`已加入草稿：新增 ${result.added} 条、更新 ${result.updated} 条。请检查并保存模型。`, `Applied to draft: ${result.added} added, ${result.updated} updated. Review and save the model.`)
        : text('文件中没有规则，当前草稿未改变。', 'No rules in this file. The draft is unchanged.'))
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : String(e)) }
    finally { if (mounted.current) setImporting(false) }
  }
  const featureOptions = features.map(f => [f.key, `${f.name}${f.unit ? ` (${f.unit})` : ''} · ${f.key}`] as [string, string])
  const standard = draft && standardConversion(draft.sourceUnit, draft.targetUnit)
  return <section className="h-full min-w-0 overflow-y-auto p-4 md:p-6">
    <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><h2 className="text-lg font-semibold">{text('取值映射', 'Value mappings')}</h2><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{text('选择两个特征，自定义双向对应关系或数值换算。任一侧有明确值时推导另一侧；未配置、对应不唯一或两侧冲突时保留待确认。', 'Define bidirectional value pairs or numeric conversions between two features. Either side can supply the input. Missing mappings, ambiguity and conflicts need review.')}</p><p className="mt-1 text-xs text-muted-foreground">{text('可手动配置，也可写提示词生成后检查、试算。保存并发布修订，产品采用该版本后，在提取或复核时执行。', 'Configure manually or generate from a prompt, then inspect and test. Save and publish a revision; adopted products run it during extraction or review.')}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" disabled={!parsed.success} onClick={() => download(true)}><Icon icon={Download01Icon} className="size-4"/>{text('下载模板', 'Download template')}</Button>
        <Button variant="outline" disabled={!parsed.success} onClick={() => download(false)}><Icon icon={Download01Icon} className="size-4"/>{text('导出规则', 'Export rules')}</Button>
        <Button variant="outline" disabled={!editable || !parsed.success || importing || Boolean(draft)} onClick={() => fileInput.current?.click()}>{importing ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : <Icon icon={Upload01Icon} className="size-4"/>}{text('导入规则', 'Import rules')}</Button>
        <Button disabled={!editable || !parsed.success || importing} onClick={() => open()}><Icon icon={Add01Icon} className="size-4"/>{text('新增取值映射', 'Add mapping')}</Button>
      </div>
    </div>
    <input ref={fileInput} type="file" accept=".xlsx,.xls" aria-label={text('导入特征规则文件', 'Import feature rules file')} hidden onChange={event => void importFile(event)}/>
    <p className="mt-3 text-xs text-muted-foreground">{text('Excel 按规则编码更新或追加，保留其他规则；校验通过后加入当前草稿，需保存模型。双向规则至少一端特征已存在，缺失端随规则补建；文件可携带证据内容。文件最大 10 MiB，每张数据表最多 10000 行，模型最多 100 条规则。', 'Excel updates or adds by rule ID and preserves other rules. Validated rules enter the draft; save the model afterwards. Either feature of a bidirectional rule must already exist. The missing side is created; evidence can be included in the file. Maximum 10 MiB, 10000 rows per sheet and 100 rules per model.')}</p>
    {importStatus && <p role="status" className="mt-3 text-sm text-muted-foreground">{importStatus}</p>}
    {!parsed.success && <p role="alert" className="mt-4 text-sm text-destructive">{text('请先修正模型中尚未完成的配置。', 'Complete the current model configuration first.')}</p>}
    {!draft && error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}
    <div className="mt-5 space-y-3">{!rules.length ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">{text('尚未配置取值映射。新建草稿修订后可添加。', 'No value mappings. Create a draft revision to add one.')}</p> : rules.map(saved => {
      const rule = asBidirectionalMapping(saved), arrow = isBidirectional(saved) ? '↔' : '→'
      return <article key={rule.id} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border p-4"><div className="min-w-0 space-y-1"><h3 className="break-words font-medium">{rule.name} <span className="text-xs text-muted-foreground">{rule.active ? text('启用', 'Enabled') : text('停用', 'Disabled')}</span></h3><p className="text-sm">{label(rule.sourceAssignmentRef)} {arrow} {label(rule.targetAssignmentRef)}</p><p className="break-words text-xs text-muted-foreground">{rule.kind === 'value_mapping' ? rule.mappings.map(m => `${m.from} ${arrow} ${m.to}`).join('；') : `${rule.sourceUnit} ${arrow} ${rule.targetUnit} · B = A × ${rule.factor} + ${rule.offset}`}</p>{!isBidirectional(saved) && <p className="text-xs text-muted-foreground">{text('历史单向规则；编辑并保存新修订后升级为双向。', 'Legacy one-way rule. Editing and saving a new revision upgrades it to bidirectional.')}</p>}<p className="break-words text-xs text-muted-foreground">{rule.rationale}</p></div><div className="flex shrink-0 gap-1"><Button variant="ghost" size="sm" disabled={importing} onClick={() => open(saved)}><Icon icon={PencilIcon} className="size-4"/>{editable ? text('编辑', 'Edit') : text('查看 / 试算', 'View / test')}</Button>{editable && <Button variant="ghost" size="sm" aria-label={`${text('删除', 'Delete')} ${rule.name}`} disabled={importing} onClick={() => commit(rules.filter(r => r.id !== rule.id))}><Icon icon={Delete02Icon} className="size-4"/></Button>}</div></article>
    })}</div>
    <Dialog open={Boolean(draft)} onOpenChange={open => { if (!open) close() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{text('配置双向取值映射', 'Configure bidirectional mapping')}</DialogTitle><DialogDescription>{text('A 与 B 相互推导；已有值不被自动覆盖。生成内容需检查后保存。', 'A and B derive each other. Existing values are preserved. Review generated content before saving.')}</DialogDescription></DialogHeader>
      <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full px-4 pb-4 pt-1">{draft && <form onSubmit={save} className="grid min-w-0 w-full max-w-full grid-cols-1 gap-4">
        <fieldset disabled={!editable || generating} className="grid min-w-0 gap-4">
          <div className="grid min-w-0 gap-4 sm:grid-cols-2"><Field label={text('特征 A *', 'Feature A *')}><Choice value={draft.source} choices={featureOptions} onChange={source => update({ source, sourceUnit: features.find(f => f.key === source)?.unit ?? '' })}/></Field><Field label={text('特征 B *', 'Feature B *')}><Choice value={draft.target} choices={featureOptions.filter(([key]) => key !== draft.source)} onChange={target => update({ target, targetUnit: features.find(f => f.key === target)?.unit ?? '' })}/></Field></div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-2"><Field label={text('映射方式', 'Mapping method')}><Choice value={draft.kind} choices={[[ 'value_mapping', text('取值对应表', 'Value pairs') ], [ 'numeric_mapping', text('数值换算', 'Numeric conversion') ]]} onChange={value => update({ kind: value as Draft['kind'] })}/></Field><Field label={text('状态', 'Status')}><Choice value={draft.active ? 'on' : 'off'} choices={[[ 'on', text('启用', 'Enabled') ], [ 'off', text('停用', 'Disabled') ]]} onChange={value => update({ active: value === 'on' })}/></Field></div>
          {draft.kind === 'numeric_mapping' && <div className="grid min-w-0 gap-4 sm:grid-cols-2"><Field label={text('A 的单位 *', 'A unit *')}><Input value={draft.sourceUnit} onChange={e => update({ sourceUnit: e.target.value.trim() })}/></Field><Field label={text('B 的单位 *', 'B unit *')}><Input value={draft.targetUnit} onChange={e => update({ targetUnit: e.target.value.trim() })}/></Field><Field label={text('A 的小数位数（B → A）', 'A decimals (B → A)')}><Input type="number" min={0} max={6} value={draft.reverseDecimals} onChange={e => update({ reverseDecimals: Number(e.target.value) })}/></Field><Field label={text('B 的小数位数（A → B）', 'B decimals (A → B)')}><Input type="number" min={0} max={6} value={draft.decimals} onChange={e => update({ decimals: Number(e.target.value) })}/></Field><p className="text-xs text-muted-foreground sm:col-span-2">{text('马力单位请明确填写 PS（公制）或 hp（机械）。标准功率单位自动使用固定换算系数。', 'Specify PS (metric) or hp (mechanical) for horsepower. Standard power units use fixed conversion factors.')}</p></div>}
          <div className="grid min-w-0 gap-2 rounded-lg border p-3"><Field label={text('用提示词描述映射（可选）', 'Describe the mapping (optional)')}><Textarea value={draft.prompt} maxLength={4000} onChange={e => update({ prompt: e.target.value })} placeholder={text('例如：汽车电机旋转方向为“双”时，方向牌为“双向”；反向同样成立，其他值保留待确认。', 'Describe the exact value pairs or numeric conversion, including units.')}/></Field><Button type="button" variant="outline" className="justify-self-start" disabled={!draft.source || !draft.target || draft.prompt.trim().length < 3} onClick={() => void generate()}>{generating && <Icon icon={Loading02Icon} className="size-4 animate-spin"/>}{text('生成映射', 'Generate mapping')}</Button><p className="text-xs text-muted-foreground">{text('使用应用管理中配置的特征评估模型。生成后检查下方对应表或公式，并双向试算。', 'Uses the feature evaluation model configured in Application Management. Inspect the table or formula below and test both directions.')}</p></div>
          {generated && <p role="status" className="text-sm text-muted-foreground">{text('已生成，请检查下方规则并试算，尚未保存。', 'Generated. Inspect and test the rule below; it has not been saved.')}</p>}
          <Field label={text('规则名称 *', 'Rule name *')}><Input value={draft.name} onChange={e => update({ name: e.target.value })}/></Field>
          {draft.kind === 'value_mapping' ? <div className="grid min-w-0 gap-2"><Label>{text('取值对应表 *（双向精确匹配）', 'Value pairs * (bidirectional exact match)')}</Label>{draft.mappings.map((mapping, index) => <div key={index} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2"><Input aria-label={text('A 的值', 'A value')} value={mapping.from} onChange={e => update({ mappings: draft.mappings.map((m, i) => i === index ? { ...m, from: e.target.value } : m) })}/><span>↔</span><Input aria-label={text('B 的值', 'B value')} value={mapping.to} onChange={e => update({ mappings: draft.mappings.map((m, i) => i === index ? { ...m, to: e.target.value } : m) })}/><Button type="button" variant="ghost" size="icon" disabled={draft.mappings.length === 1} aria-label={text('删除对应值', 'Remove pair')} onClick={() => update({ mappings: draft.mappings.filter((_, i) => i !== index) })}><Icon icon={Delete02Icon} className="size-4"/></Button></div>)}<Button type="button" variant="outline" className="justify-self-start" onClick={() => update({ mappings: [...draft.mappings, { from: '', to: '' }] })}><Icon icon={Add01Icon} className="size-4"/>{text('添加对应值', 'Add pair')}</Button><p className="text-xs text-muted-foreground">{text('同一值出现多个对应项时，该方向保留待确认。不会自动取第一项。', 'Multiple matches remain unresolved in that direction.')}</p></div>
            : <div className="grid min-w-0 gap-3 rounded-lg border p-3"><p className="break-words text-sm">B = A × {draft.factor || '…'} + {draft.offset || '…'}<br/>A = (B − {draft.offset || '…'}) ÷ {draft.factor || '…'}</p><div className="grid min-w-0 gap-4 sm:grid-cols-2"><Field label={text('换算系数 *（非零）', 'Factor * (nonzero)')}><Input type="number" step="any" disabled={Boolean(standard)} value={draft.factor} onChange={e => update({ factor: e.target.value })}/></Field><Field label={text('偏移量 *', 'Offset *')}><Input type="number" step="any" disabled={Boolean(standard)} value={draft.offset} onChange={e => update({ offset: e.target.value })}/></Field></div></div>}
          <div className="grid min-w-0 gap-2"><Label>{text('适用条件（全部满足；留空表示始终适用）', 'Conditions (all must hold; empty means always)')}</Label>{draft.conditions.map((c, index) => <div key={index} className="grid min-w-0 gap-2 rounded-md border p-3"><Choice value={c.featureKey} choices={featureOptions.filter(([key]) => key !== draft.source && key !== draft.target)} onChange={featureKey => update({ conditions: draft.conditions.map((item, i) => i === index ? { ...item, featureKey } : item) })}/><div className="flex min-w-0 gap-2"><Choice value={c.operator} choices={[[ 'eq', '=' ], [ 'in', text('属于（逗号分隔）', 'In (comma separated)') ], [ 'gte', '≥' ], [ 'lte', '≤' ], [ 'exists', text('有值', 'Exists') ]]} onChange={value => update({ conditions: draft.conditions.map((item, i) => i === index ? { ...item, operator: value as Condition['operator'] } : item) })}/>{c.operator !== 'exists' && <Input aria-label={text('条件值', 'Condition value')} value={c.value} onChange={e => update({ conditions: draft.conditions.map((item, i) => i === index ? { ...item, value: e.target.value } : item) })}/>}<Button type="button" variant="ghost" size="icon" aria-label={text('删除条件', 'Remove condition')} onClick={() => update({ conditions: draft.conditions.filter((_, i) => i !== index) })}><Icon icon={Delete02Icon} className="size-4"/></Button></div></div>)}<Button type="button" variant="outline" className="justify-self-start" onClick={() => update({ conditions: [...draft.conditions, { featureKey: '', operator: 'eq', value: '' }] })}>{text('添加条件', 'Add condition')}</Button></div>
          <Field label={text('规则依据 *', 'Rationale *')}><Textarea value={draft.rationale} onChange={e => update({ rationale: e.target.value })}/></Field>
          <Field label={text('来源证据编码（可选，逗号分隔）', 'Evidence IDs (optional, comma separated)')}><Input value={draft.evidenceIds.join(', ')} onChange={e => update({ evidenceIds: e.target.value.split(/[,，]/).map(v => v.trim()).filter(Boolean) })}/></Field>
        </fieldset>
        <div className="grid min-w-0 gap-3 rounded-lg border bg-muted/20 p-3"><h3 className="text-sm font-medium">{text('双向试算', 'Test both directions')}</h3><p className="text-xs text-muted-foreground">{text('填写任一侧，检查另一侧结果；填写两侧可检查一致性。不会写入产品。', 'Fill either side to derive the other, or both to check consistency. Product values are unchanged.')}</p>{[...new Set([draft.source, draft.target, ...draft.conditions.map(c => c.featureKey), ...features.filter(f => f.key === draft.source || f.key === draft.target).flatMap(f => f.applicability?.all.map(c => c.featureKey) ?? [])].filter(Boolean))].map(key => <Field key={key} label={label(key)}><Input value={sample[key] ?? ''} onChange={e => { setSample({ ...sample, [key]: e.target.value }); setPreview([]) }}/></Field>)}<Button type="button" variant="outline" className="justify-self-start" disabled={generating} onClick={test}>{text('试算', 'Test')}</Button>{preview.map((line, index) => <p key={index} role="status" className="break-words text-sm">{line}</p>)}</div>
        {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={close}>{text('关闭', 'Close')}</Button>{editable && <Button type="submit" disabled={generating}>{text('添加到草稿', 'Apply to draft')}</Button>}</div>
      </form>}</div></div>
    </DialogContent></Dialog>
  </section>
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="grid min-w-0 gap-1.5 text-sm"><span>{label}</span>{children}</label> }
function Choice({ value, choices, onChange }: { value: string; choices: [string, string][]; onChange: (value: string) => void }) { return <Select value={value} onValueChange={onChange}><SelectTrigger className="min-w-0 w-full [&>span]:truncate"><SelectValue placeholder="—"/></SelectTrigger><SelectContent>{choices.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select> }

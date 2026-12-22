import * as React from 'react'
import { Add01Icon, Delete02Icon, PencilIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow, Textarea
} from '@xpert-ai/plugin-shadcn-ui'
import { emptySuperBomModel, getSuperBomFeatures, superBomModelSchema } from '../../../domain/super-bom-model'
import { objectArray, objectValue, stringValue, type JsonObject, type JsonValue } from '../../bom-lifecycle-flow/src/bridge'
import { ownerKindLabels, semanticCategoryLabel, superBomFieldLabel } from '../../../domain/super-bom-labels'
import { modelFieldLabel, ownerLabel } from './model-labels'
import { FeatureBindingEditor } from './feature-binding-editor'
import { FeatureUsageTable } from './feature-usage-table'
import { featureUsageRows } from './feature-usage-view'
import { createTreeI18n } from './tree-i18n'
import { MatchPolicyEditor } from './match-policy-editor'

export type ModelSection = 'sourceEvidence' | 'requirementCategories' | 'featureDefinitions' | 'featureAssignments' | 'objectClasses' | 'componentRoles' | 'featureBindings' | 'featureUsages' | 'nodes' | 'rules'
export type FieldSpec = { key: string; label: string; type?: 'number' | 'boolean' | 'list' | 'json'; options?: string[]; required?: boolean }
const field = (key: string, label: string, extra: Omit<FieldSpec, 'key' | 'label'> = {}): FieldSpec => ({ key, label, ...extra })
const evidence = field('evidenceIds', '证据引用（逗号分隔）', { type: 'list' })
const keyName = [field('key', '编码', { required: true }), field('name', '名称', { required: true })]
export const fields: Record<Exclude<ModelSection, 'featureBindings'>, FieldSpec[]> = {
  featureUsages: [field('key', '关系编码', { required: true }), field('sourceAssignmentRef', '来源需求绑定编码', { required: true }),
    field('targetOwnerKind', '目标归属粒度', { options: ['object_class', 'component_role', 'structure_node', 'material', 'node_instance'], required: true }),
    field('targetOwnerRef', '目标对象编码', { required: true }), field('targetParameterKey', '目标参数编码（数量映射可留空）'),
    field('purposes', '用途（selection / change_impact）', { type: 'list', required: true }),
    field('operator', '参数检查', { options: ['equals', 'one_of', 'gte', 'lte', 'range'] }),
    field('tolerance', '明确工程公差', { type: 'number' }), field('quantitySemantics', '数量语义', { options: ['per_parent', 'per_product'] }),
    field('applicability', '适用条件', { type: 'json' }), evidence],
  featureDefinitions: [...keyName, field('revision', '定义修订', { type: 'number', required: true }), field('description', '说明'),
    field('categoryKey', '特征语义分类', { required: true }), field('requirementCategoryCode', '需求分类', { required: true }),
    field('valueType', '值类型', { options: ['string', 'number', 'boolean', 'enum', 'multi_enum'], required: true }), field('unit', '单位'),
    field('aliases', '别名（逗号分隔）', { type: 'list' }), field('purposes', '业务用途（逗号分隔）', { type: 'list', required: true }),
    field('valueDomain', '数值范围与精度', { type: 'json' }), field('options', '枚举选项', { type: 'json' }),
    field('optionValidation', '枚举校验', { options: ['block', 'warn'] }), field('position', '排序', { type: 'number' }), evidence],
  featureAssignments: [field('key', '绑定编码', { required: true }), field('definitionRef', '特征定义编码', { required: true }),
    field('definitionRevision', '定义修订', { type: 'number', required: true }),
    field('ownerKind', '归属粒度', { options: ['root', 'object_class', 'component_role', 'structure_node', 'material', 'node_instance'], required: true }),
    field('ownerRef', '归属对象编码（整机填 root）', { required: true }), field('required', '必填', { type: 'boolean' }),
    field('applicability', '适用条件', { type: 'json' }), field('valueConstraint', '取值约束', { type: 'json' }),
    field('matchPolicy', '匹配策略', { type: 'json' }), field('selectionPolicy', '选型展示策略', { type: 'json' }), evidence],
  objectClasses: [...keyName, field('revision', '类别修订', { type: 'number', required: true }), field('parentClassId', '父类别编码'),
    field('featureDefinitionRefs', '特征定义编码（逗号分隔）', { type: 'list' }), field('description', '说明'), evidence],
  componentRoles: [...keyName, field('allowedClassRefs', '允许类别（逗号分隔）', { type: 'list' }), field('description', '角色要求'), evidence],
  sourceEvidence: [field('id', '证据编码', { required: true }), field('sourceType', '来源类型', { options: ['knowledge_document', 'human', 'source_file'], required: true }),
    field('documentName', '来源名称'), field('evidenceText', '证据原文', { required: true }), field('knowledgebaseId', '知识库 ID'), field('knowledgeDocumentId', '知识文档 ID'),
    field('sourceFileRef', '来源文件引用'), field('sourceFileHash', '来源文件 SHA-256'), field('sourceLocator', '来源定位'), field('page', '页码', { type: 'number' }),
    field('chunkId', '文本块'), field('sourceBlockIds', '来源块引用', { type: 'list' }), field('confidence', '置信度', { type: 'number' }), field('contentHash', '内容哈希')],
  requirementCategories: [field('code', '编码', { required: true }), field('name', '分类名称', { required: true }), field('description', '说明'), field('position', '排序', { type: 'number' }), evidence],
  nodes: [field('nodeKey', '节点编码', { required: true }), field('parentNodeKey', '父节点'), field('nodeType', '类型', { options: ['assembly', 'material', 'operation'] }),
    field('description', '描述', { required: true }), field('specification', '规格'), field('quantity', '配置数量', { type: 'number' }), field('unit', '单位'),
    field('baseIncluded', '默认包含', { type: 'boolean' }), field('position', '排序', { type: 'number' }), field('metadata', '节点属性', { type: 'json' }), evidence],
  rules: [field('code', '规则编码', { required: true }), field('name', '名称', { required: true }), field('targetNodeKey', '目标节点', { required: true }),
    field('action', '动作', { options: ['include', 'exclude', 'replace', 'derive'] }), field('condition', '触发条件', { type: 'json' }), field('payload', '动作参数', { type: 'json' }),
    field('priority', '优先级', { type: 'number' }), field('active', '启用', { type: 'boolean' }), field('explanation', '说明'), evidence]
}
export const sectionLabels: Record<ModelSection, string> = { sourceEvidence: '来源证据', requirementCategories: '需求分类', featureDefinitions: '特征定义', featureAssignments: '归属绑定', objectClasses: '对象分类', componentRoles: '组件角色', featureBindings: '提取规则', featureUsages: '需求与组件映射', nodes: '配置结构', rules: '选配规则' }
const defaults: Partial<Record<ModelSection, JsonObject>> = {
  featureUsages: { targetOwnerKind: 'structure_node', purposes: ['selection', 'change_impact'], evidenceIds: [] },
  featureDefinitions: { revision: 1, valueType: 'string', purposes: ['display'], aliases: [], options: [], position: 0, optionValidation: 'warn', evidenceIds: [] },
  featureAssignments: { definitionRevision: 1, required: false, matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }, evidenceIds: [] },
  objectClasses: { revision: 1, featureDefinitionRefs: [], evidenceIds: [] }, componentRoles: { allowedClassRefs: [], evidenceIds: [] },
  nodes: { nodeType: 'material', quantity: 1, unit: 'PC', baseIncluded: false, position: 0, metadata: {}, evidenceIds: [] },
  rules: { action: 'include', active: true, priority: 0, condition: {}, evidenceIds: [] }
}

export function ModelSectionEditor({ section, model, editable, onChange, onOpenDrawingRule, locale = 'zh' }: {
  section: ModelSection; model: JsonObject; editable: boolean; onChange: (model: JsonObject) => void; onOpenDrawingRule?: (index: number) => void; locale?: string
}) {
  const [editor, setEditor] = React.useState<{ index?: number; value: JsonObject }>()
  const [error, setError] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [owner, setOwner] = React.useState('all')
  const [category, setCategory] = React.useState('all')
  const [purpose, setPurpose] = React.useState('all')
  const items = objectArray(model[section])
  const i18n = createTreeI18n(locale)
  const usageRows = section === 'featureUsages' ? featureUsageRows(model, i18n).filter(row => !search || row.searchText.includes(search.toLocaleLowerCase())) : []
  const save = (next: JsonObject[]) => {
    const result = superBomModelSchema.safeParse({ ...model, [section]: next })
    if (!result.success) { setError(result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('；')); return false }
    onChange(toJson(result.data)); setError(''); return true
  }
  if (section === 'featureBindings') return <FeatureBindingEditor model={model} editable={editable} onChange={onChange} onOpenDrawingRule={onOpenDrawingRule}/>
  const owners = (item: JsonObject) => objectArray(model['featureAssignments']).filter(a => a['definitionRef'] === item['key'])
  const visible = items.map((item,index) => ({item,index})).filter(({item}) => (!search || `${JSON.stringify(item)} ${fields[section].map(f => modelFieldLabel(section, f.key, item, model)).join(' ')} ${owners(item).map(a => ownerLabel(a, model)).join(' ')}`.toLowerCase().includes(search.toLowerCase())) && (section !== 'featureDefinitions' || (owner === 'all' || owners(item).some(a => a['ownerKind'] === owner)) && (category === 'all' || item['categoryKey'] === category) && (purpose === 'all' || Array.isArray(item['purposes']) && item['purposes'].includes(purpose))))
  const columns = section === 'featureDefinitions' ? fields[section].filter(f => ['key', 'name', 'revision', 'valueType', 'unit', 'categoryKey'].includes(f.key)) : fields[section].filter(f => !['json', 'boolean', 'list'].includes(f.type || '')).slice(0, 7)
  return <div className="grid gap-3">
    <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">{items.length} {section === 'featureDefinitions' ? '个属性定义（不是记录数或取值数）。同一属性可用于多个物料与 BOM 位置。' : '项 · 保存时检查引用关系和修订，完整保留扩展选项与来源证据。'}</p>{editable && <Button size="sm" variant="outline" onClick={() => { setError(''); setEditor({ value: defaults[section] || {} }) }}><Icon icon={Add01Icon} className="size-4"/>新增</Button>}</div>
    <div className="flex flex-wrap gap-2"><Input className={section === 'featureUsages' ? 'w-72 max-w-full' : 'w-60'} aria-label={section === 'featureUsages' ? i18n.t('usageSearch') : '搜索模型项'} placeholder={section === 'featureUsages' ? i18n.t('usageSearch') : '搜索编码、名称或属性'} value={search} onChange={event => setSearch(event.target.value)}/>{section === 'featureDefinitions' && <>
      <Select value={owner} onValueChange={setOwner}><SelectTrigger className="w-40" aria-label="归属筛选"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部归属</SelectItem>{Object.entries(ownerKindLabels).map(([key,label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select>
      <Select value={category} onValueChange={setCategory}><SelectTrigger className="w-44" aria-label="语义分类筛选"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部语义分类</SelectItem>{[...new Set(items.map(item => stringValue(item['categoryKey'])))].filter(Boolean).map(key => <SelectItem key={key} value={key}>{semanticCategoryLabel(key)}</SelectItem>)}</SelectContent></Select>
      <Select value={purpose} onValueChange={setPurpose}><SelectTrigger className="w-40" aria-label="用途筛选"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部用途</SelectItem>{[['configuration_input','配置输入'],['selection_constraint','选型约束'],['derived_output','派生输出'],['substitution','替代判断'],['inspection','检验要求'],['display','展示']].map(([key,label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></>}</div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {section === 'featureUsages' ? <FeatureUsageTable rows={usageRows} editable={editable} i18n={i18n} onEdit={index => { setError(''); setEditor({ index, value: structuredClone(items[index]) }) }} onDelete={index => { save(items.filter((_, i) => i !== index)) }}/>
    : <div className="overflow-x-auto"><Table><TableHeader><TableRow>{columns.map(f => <TableHead key={f.key}>{f.label}</TableHead>)}{section === 'featureDefinitions' && <TableHead>归属对象</TableHead>}{editable && <TableHead>操作</TableHead>}</TableRow></TableHeader><TableBody>{visible.map(({item, index}) => <TableRow key={index}>
      {columns.map(f => <TableCell key={f.key} className={["evidenceText", "description"].includes(f.key) ? "min-w-64 max-w-96 break-words" : "min-w-24 max-w-72 break-words"}>{modelFieldLabel(section, f.key, item, model)}</TableCell>)}
      {section === 'featureDefinitions' && <TableCell className="max-w-64 break-words">{owners(item).map(a => ownerLabel(a, model)).join('；') || '未绑定'}</TableCell>}
      {editable && <TableCell><div className="flex"><Button variant="ghost" size="icon-sm" aria-label="编辑" onClick={() => setEditor({ index, value: structuredClone(item) })}><Icon icon={PencilIcon} className="size-4"/></Button><Button variant="ghost" size="icon-sm" aria-label="删除" onClick={() => save(items.filter((_, i) => i !== index))}><Icon icon={Delete02Icon} className="size-4"/></Button></div></TableCell>}
    </TableRow>)}</TableBody></Table></div>}
    {!items.length && section !== 'featureUsages' && <p className="py-12 text-center text-muted-foreground">暂无{sectionLabels[section]}{editable ? '，可新增并保存到草稿。' : '。'}</p>}
    <Dialog open={Boolean(editor)} onOpenChange={open => !open && setEditor(undefined)}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
      <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{sectionLabels[section]}</DialogTitle><DialogDescription>归属必须显式指定。取值样本不会自动成为选配约束。</DialogDescription></DialogHeader>
      <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full px-4 pb-4 pt-1"><div className="grid min-w-0 gap-4 md:grid-cols-2">{editor && fields[section].map(spec => <EditorField key={spec.key} spec={spec} value={editor.value[spec.key]} hint={modelFieldLabel(section, spec.key, editor.value, model)} onChange={value => setEditor({ ...editor, value: { ...editor.value, [spec.key]: value } })}/>)}</div>{error && <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>}</div></div>
      <DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={() => setEditor(undefined)}>取消</Button><Button onClick={() => {
        if (!editor) return
        const next = [...items]; if (editor.index === undefined) next.push(editor.value); else next[editor.index] = editor.value
        if (save(next)) setEditor(undefined)
      }}>保存到草稿</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>
}
export function EditorField({ spec, value, hint, onChange }: { spec: FieldSpec; value: JsonValue | undefined; hint: string; onChange: (value: JsonValue | undefined) => void }) {
  const id = React.useId()
  const [jsonText, setJsonText] = React.useState(spec.type === 'json' && value !== undefined ? JSON.stringify(value, null, 2) : '')
  const [invalid, setInvalid] = React.useState(false)
  if (spec.key === 'matchPolicy') return <MatchPolicyEditor value={value} onChange={onChange}/>
  if (spec.type === 'boolean') return <label htmlFor={id} className="flex items-center gap-2"><Checkbox id={id} checked={value === true} onCheckedChange={v => onChange(v === true)}/>{spec.label}</label>
  return <div className={spec.type === 'json' ? 'grid gap-1.5 md:col-span-2' : 'grid gap-1.5'}><label htmlFor={id} className="text-sm font-medium">{spec.label}{spec.required ? ' *' : ''}</label>
    {spec.options ? <Select value={stringValue(value)} onValueChange={onChange}><SelectTrigger id={id}><SelectValue placeholder="请选择"/></SelectTrigger><SelectContent>{spec.options.map(option => <SelectItem key={option} value={option}>{superBomFieldLabel(spec.key, option)}</SelectItem>)}</SelectContent></Select>
      : spec.type === 'json' ? <><Textarea id={id} value={jsonText} aria-invalid={invalid} onChange={event => { const text = event.target.value; setJsonText(text); try { onChange(text.trim() ? JSON.parse(text) as JsonValue : undefined); setInvalid(false) } catch { onChange(text); setInvalid(true) } }}/>{invalid && <span role="alert" className="text-sm text-destructive">JSON 格式有误</span>}</>
      : <Input id={id} type={spec.type === 'number' ? 'number' : 'text'} value={Array.isArray(value) ? value.join(', ') : value === undefined || value === null ? '' : String(value)} onChange={event => { const text = event.target.value; onChange(spec.type === 'list' ? text.split(',').map(s => s.trim()).filter(Boolean) : spec.type === 'number' ? text === '' ? undefined : Number(text) : text || undefined) }}/>}
    {!spec.options && hint !== '—' && hint !== String(value ?? '') && !['json', 'list'].includes(spec.type || '') && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}
const toJson = (value: unknown): JsonObject => JSON.parse(JSON.stringify(value)) as JsonObject
export function emptyModel(): JsonObject { return toJson(emptySuperBomModel()) }
export function modelFromDetail(detail?: JsonObject): JsonObject {
  if (!detail) return emptyModel()
  const { family: _family, version: _version, ...model } = detail
  return toJson(superBomModelSchema.parse(model))
}
export function resolvedFeatures(model: JsonObject): JsonObject[] { return getSuperBomFeatures(superBomModelSchema.parse(model)).map(toJson) }
export function stableModel(value: JsonValue | undefined): string { return JSON.stringify(canonical(value)) }
function canonical(value: JsonValue | undefined): JsonValue | undefined { if (Array.isArray(value)) return value.map(canonical) as JsonValue[]; const object = objectValue(value); return object ? Object.fromEntries(Object.keys(object).sort().map(key => [key, canonical(object[key])])) as JsonObject : value }

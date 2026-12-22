import * as React from 'react'
import {
  Add01Icon,
  ArchiveIcon,
  BoxesIcon,
  CheckmarkCircle02Icon,
  CopyPlusIcon,
  Delete02Icon,
  FileDownIcon,
  FileSpreadsheetIcon,
  GitBranchIcon,
  PencilIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'

type Locale = RemoteLocale
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }
type ModelSection = 'features' | 'featureBindings' | 'nodes' | 'rules'
type FeaturePolicyOptionGroup = 'matchMode' | 'missingPolicy'

const FEATURE_POLICY_OPTION_VALUES = {
  matchMode: ['exact', 'set_contains', 'numeric_range', 'semantic'],
  missingPolicy: ['block', 'warn', 'ignore']
} as const

const FEATURE_POLICY_OPTION_LABELS = {
  'en-US': {
    matchMode: { exact: 'Exact match', set_contains: 'Set contains', numeric_range: 'Numeric range', semantic: 'Semantic match' },
    missingPolicy: { block: 'Block if missing', warn: 'Warn if missing', ignore: 'Ignore if missing' }
  },
  'zh-Hans': {
    matchMode: { exact: '精确匹配', set_contains: '集合包含', numeric_range: '数值范围', semantic: '语义匹配' },
    missingPolicy: { block: '缺失时阻断', warn: '缺失时警告', ignore: '缺失时忽略' }
  }
} as const

interface SuperBomLibraryProps {
  families: JsonObject[]
  familyId: string
  versionId: string
  detail?: JsonObject
  locale: Locale
  busy: boolean
  error?: string
  onSelectFamily: (id: string) => void
  onSelectVersion: (id: string) => void
  onAction: (key: string, input: JsonObject) => Promise<JsonObject | undefined>
  onImport: () => void
  onDownloadTemplate: () => void | Promise<void>
  onRefresh: () => void | Promise<void>
}

const COPY = defineRemoteMessages({
  'en-US': {
    title: 'Super BOM Library', families: 'Product families', versions: 'Versions', newFamily: 'New family', editFamily: 'Edit family',
    archive: 'Archive family', restore: 'Restore family', import: 'Import workbook', downloadTemplate: 'Download template', newRevision: 'New revision', publish: 'Publish version',
    deleteDraft: 'Delete draft', saveModel: 'Save model', code: 'Code', name: 'Name', description: 'Description', status: 'Status',
    version: 'Version', summary: 'Change summary', projects: 'Quotation usage', features: 'Features', featureBindings: 'Source bindings', nodes: 'Structure nodes', rules: 'Configuration rules',
    required: 'Required', type: 'Value type', options: 'Options', nodeKey: 'Node key', parent: 'Parent',
    quantity: 'Quantity', unit: 'Unit', ruleCode: 'Rule code', target: 'Target node', action: 'Action', priority: 'Priority',
    condition: 'Condition JSON', payload: 'Action payload JSON', explanation: 'Explanation', add: 'Add', edit: 'Edit', remove: 'Remove',
    cancel: 'Cancel', save: 'Save', create: 'Create', initialVersion: 'Initial version', baseVersion: 'Base version', active: 'Active', inactive: 'Archived',
    draft: 'Draft', published: 'Published', retired: 'Retired', immutable: 'Published versions are immutable. Create a new revision to change the model.',
    emptyFamily: 'Create or import a Super BOM product family.', emptyVersion: 'Select a version to inspect its product configuration model.',
    modelCounts: 'Features / bindings / nodes / rules', dirty: 'Unsaved model changes', publishTitle: 'Publish this Super BOM version?',
    publishBody: 'Publishing makes this version immutable and makes it available to new quotation projects.', deleteTitle: 'Permanently delete this draft?',
    deleteBody: 'The draft Features, source bindings, nodes and rules will be permanently deleted. Published or referenced versions cannot be deleted.',
    archiveTitle: 'Archive this product family?', archiveBody: 'Archived families remain auditable but cannot be selected by new quotation projects.',
    optionHelp: 'One option per line: code | label | value. Values accept text, numbers, true or false.',
    metadata: 'Metadata JSON', specification: 'Specification', nodeType: 'Node type', baseIncluded: 'Base included', position: 'Position',
    activeVersion: 'Active version', noActiveVersion: 'No published version', familyDescription: 'Maintain versioned product structure intent, Features and selection rules. Actual material numbers belong to the Standard PBOM Library.',
    matchMode: 'Match mode', requiredForMatch: 'Required for match', matchWeight: 'Match weight', missingPolicy: 'Missing policy',
    sourceKind: 'Source kind', sourceCategory: 'Source category', sourceAttribute: 'Source attribute', confirmationPolicy: 'Confirmation policy', refresh: 'Refresh', revisionDescription: 'Copy the selected complete model into a new editable draft.', modelDraftHelp: 'After editing the local draft, use Save model to commit the whole version.'
  },
  'zh-Hans': {
    title: '超级 BOM 库', families: '产品族', versions: '版本', newFamily: '新建产品族', editFamily: '编辑产品族',
    archive: '停用产品族', restore: '恢复产品族', import: '导入工作簿', downloadTemplate: '下载模板', newRevision: '新建修订', publish: '发布版本',
    deleteDraft: '删除草稿', saveModel: '保存模型', code: '编码', name: '名称', description: '描述', status: '状态',
    version: '版本', summary: '变更说明', projects: '报价引用', features: '产品特征', featureBindings: '来源绑定', nodes: '结构节点', rules: '配置规则',
    required: '必填', type: '值类型', options: '选项', nodeKey: '节点键', parent: '父节点',
    quantity: '数量', unit: '单位', ruleCode: '规则编码', target: '目标节点', action: '动作', priority: '优先级',
    condition: '条件 JSON', payload: '动作载荷 JSON', explanation: '规则说明', add: '新增', edit: '编辑', remove: '移除',
    cancel: '取消', save: '保存', create: '创建', initialVersion: '初始版本', baseVersion: '基准版本', active: '启用', inactive: '已停用',
    draft: '草稿', published: '已发布', retired: '已退役', immutable: '已发布版本不可修改；如需变更，请创建新的修订版本。',
    emptyFamily: '请新建或导入一个超级 BOM 产品族。', emptyVersion: '请选择版本以查看其产品配置模型。',
    modelCounts: '特征 / 绑定 / 节点 / 规则', dirty: '模型存在未保存修改', publishTitle: '确认发布此超级 BOM 版本？',
    publishBody: '发布后版本不可修改，并可供新的报价项目选择。', deleteTitle: '永久删除此草稿？',
    deleteBody: '草稿中的 Features、来源绑定、节点和规则将被永久删除；已发布或已被引用的版本不可删除。',
    archiveTitle: '停用此产品族？', archiveBody: '停用后仍保留完整审计，但新的报价项目不能再选择该产品族。',
    optionHelp: '每行一个选项：编码 | 标签 | 值。值可为文本、数字、true 或 false。',
    metadata: '元数据 JSON', specification: '规格', nodeType: '节点类型', baseIncluded: '基础包含', position: '顺序',
    activeVersion: '当前发布版本', noActiveVersion: '尚无发布版本', familyDescription: '维护版本化产品结构意图、Features 与选配规则；实际物料号统一来自标准 PBOM 库。',
    matchMode: '匹配模式', requiredForMatch: '匹配必填', matchWeight: '匹配权重', missingPolicy: '缺失策略',
    sourceKind: '来源类型', sourceCategory: '来源分类', sourceAttribute: '来源属性', confirmationPolicy: '确认策略', refresh: '刷新', revisionDescription: '从所选版本复制完整模型，形成可编辑的新草稿。', modelDraftHelp: '保存到本地草稿后，请再点击“保存模型”提交整个版本。'
  }
})

/** Independent ERP-style Super BOM master-data workbench. */
export function SuperBomLibrary(props: SuperBomLibraryProps) {
  const { families, familyId, versionId, detail, locale, busy, error, onSelectFamily, onSelectVersion, onAction, onImport, onDownloadTemplate, onRefresh } = props
  const t = createRemoteI18n(COPY, locale).messages
  const selectedFamily = families.find((family) => stringValue(family['id']) === familyId)
  const versions = arrayObjects(selectedFamily?.['versions'])
  const selectedVersion = versions.find((version) => stringValue(version['id']) === versionId)
  const editable = stringValue(selectedVersion?.['status']) === 'draft'
  const [section, setSection] = React.useState<ModelSection>('features')
  const [model, setModel] = React.useState<JsonObject>({ features: [], featureBindings: [], nodes: [], rules: [] })
  const [baseline, setBaseline] = React.useState('')
  const [familyDialog, setFamilyDialog] = React.useState<'create' | 'edit'>()
  const [revisionOpen, setRevisionOpen] = React.useState(false)
  const [editor, setEditor] = React.useState<{ section: ModelSection; index?: number }>()
  const [confirm, setConfirm] = React.useState<'publish' | 'delete' | 'archive'>()

  React.useEffect(() => {
    const next = modelFromDetail(detail)
    setModel(next)
    setBaseline(stableValue(next))
  }, [stringValue(objectValue(detail?.['version'])?.['id']), numberValue(objectValue(detail?.['version'])?.['revision'])])

  const dirty = stableValue(model) !== baseline
  const items = arrayObjects(model[section])
  const replaceSection = (next: JsonObject[]) => setModel((current) => ({ ...current, [section]: next }))
  const removeItem = (index: number) => replaceSection(items.filter((_, itemIndex) => itemIndex !== index))

  return <div className="qq-library">
    <header className="qq-library-header">
      <div><div className="qq-library-title"><Icon icon={BoxesIcon} size={18}/><strong>{t.title}</strong></div><span>{t.familyDescription}</span></div>
      <div className="qq-library-actions">
        <TipButton label={t.newFamily} onClick={() => setFamilyDialog('create')}><Icon icon={Add01Icon} size={15}/>{t.newFamily}</TipButton>
        <TipButton label={t.import} onClick={onImport}><Icon icon={FileSpreadsheetIcon} size={15}/>{t.import}</TipButton>
        <TipButton label={t.downloadTemplate} onClick={onDownloadTemplate} disabled={busy || !versionId}><Icon icon={FileDownIcon} size={15}/>{t.downloadTemplate}</TipButton>
        <TipButton label={t.refresh} onClick={onRefresh} disabled={busy} icon><Icon icon={RefreshCwIcon} size={15}/></TipButton>
      </div>
    </header>
    {error && <div className="qq-alert">{error}</div>}
    <div className="qq-library-body">
      <aside className="qq-family-pane">
        <div className="qq-pane-heading"><strong>{t.families}</strong><Badge variant="outline">{families.length}</Badge></div>
        <div className="qq-family-list">{families.map((family) => <Button variant="ghost" className="qq-family-item" data-active={stringValue(family['id']) === familyId} key={stringValue(family['id'])} onClick={() => onSelectFamily(stringValue(family['id']))}>
          <span className="qq-family-item-head"><strong>{stringValue(family['name'])}</strong><Badge variant={stringValue(family['status']) === 'active' ? 'default' : 'secondary'}>{stringValue(family['status']) === 'active' ? t.active : t.inactive}</Badge></span>
          <code className="qq-family-item-code">{stringValue(family['code'])}</code>
          <span className="qq-family-item-meta">
            <small><span>{t.versions}</span><b>{arrayObjects(family['versions']).length}</b></small>
            <small><span>{t.projects}</span><b>{numberValue(family['quotationProjectCount'])}</b></small>
          </span>
        </Button>)}</div>
      </aside>

      <aside className="qq-version-pane">
        <div className="qq-pane-heading"><strong>{t.versions}</strong>{selectedFamily && <Button variant="ghost" size="icon-sm" aria-label={t.editFamily} onClick={() => setFamilyDialog('edit')}><Icon icon={PencilIcon} size={14}/></Button>}</div>
        {selectedFamily && <div className="qq-family-summary"><strong>{stringValue(selectedFamily['name'])}</strong><span>{stringValue(selectedFamily['description']) || '—'}</span><small>{t.activeVersion}: {activeVersionLabel(selectedFamily, t.noActiveVersion)}</small></div>}
        <div className="qq-version-list">{versions.map((version) => <Button variant="ghost" className="qq-version-item" data-active={stringValue(version['id']) === versionId} key={stringValue(version['id'])} onClick={() => onSelectVersion(stringValue(version['id']))}>
          <span className="qq-version-item-head"><Icon icon={GitBranchIcon} size={14}/><strong>{stringValue(version['version'])}</strong><VersionBadge status={stringValue(version['status'])} locale={locale}/></span>
          <span className="qq-version-item-meta">
            <small><span>{t.modelCounts}</span><b>{numberValue(version['featureCount'])} / {numberValue(version['bindingCount'])} / {numberValue(version['nodeCount'])} / {numberValue(version['ruleCount'])}</b></small>
            <small><span>{t.projects}</span><b>{numberValue(version['quotationProjectCount'])}</b></small>
          </span>
        </Button>)}</div>
        {selectedFamily && <div className="qq-version-actions"><Button size="sm" variant="outline" onClick={() => setRevisionOpen(true)}><Icon icon={CopyPlusIcon} size={14}/>{t.newRevision}</Button><Button size="sm" variant="outline" onClick={() => setConfirm('archive')}>{stringValue(selectedFamily['status']) === 'active' ? <Icon icon={ArchiveIcon} size={14}/> : <Icon icon={RotateCcwIcon} size={14}/>} {stringValue(selectedFamily['status']) === 'active' ? t.archive : t.restore}</Button></div>}
      </aside>

      <main className="qq-model-pane">
        {!selectedFamily ? <div className="qq-empty">{t.emptyFamily}</div> : !selectedVersion || !detail ? <div className="qq-empty">{t.emptyVersion}</div> : <>
          <div className="qq-model-toolbar">
            <div><strong>{stringValue(selectedFamily['code'])} / {stringValue(selectedVersion['version'])}</strong><span>{stringValue(selectedVersion['changeSummary']) || '—'}</span></div>
            {dirty && <Badge variant="destructive">{t.dirty}</Badge>}
            <div className="qq-model-toolbar-actions">
              {editable && <><TipButton label={t.saveModel} onClick={async () => {
                const result = await onAction('save_super_bom_model', { versionId, modelJson: JSON.stringify({ ...model, expectedRevision: numberValue(objectValue(detail['version'])?.['revision']) }) })
                if (result) setBaseline(stableValue(model))
              }} disabled={busy || !dirty}><Icon icon={SaveIcon} size={14}/>{t.saveModel}</TipButton><TipButton label={t.publish} onClick={() => setConfirm('publish')} disabled={busy || dirty}><Icon icon={CheckmarkCircle02Icon} size={14}/>{t.publish}</TipButton><TipButton label={t.deleteDraft} onClick={() => setConfirm('delete')} disabled={busy}><Icon icon={Delete02Icon} size={14}/></TipButton></>}
              {!editable && <Button size="sm" variant="outline" onClick={() => setRevisionOpen(true)}><Icon icon={CopyPlusIcon} size={14}/>{t.newRevision}</Button>}
            </div>
          </div>
          {!editable && <div className="qq-info-strip"><Icon icon={CheckmarkCircle02Icon} size={15}/>{t.immutable}</div>}
          <Tabs value={section} onValueChange={(value) => setSection(value as ModelSection)} className="qq-model-tabs">
            <TabsList variant="line"><TabsTrigger value="features">{t.features} · {arrayObjects(model['features']).length}</TabsTrigger><TabsTrigger value="featureBindings">{t.featureBindings} · {arrayObjects(model['featureBindings']).length}</TabsTrigger><TabsTrigger value="nodes">{t.nodes} · {arrayObjects(model['nodes']).length}</TabsTrigger><TabsTrigger value="rules">{t.rules} · {arrayObjects(model['rules']).length}</TabsTrigger></TabsList>
            {(['features', 'featureBindings', 'nodes', 'rules'] as ModelSection[]).map((tab) => <TabsContent key={tab} value={tab} className="qq-model-content">
              <div className="qq-model-section-actions">{editable && <Button size="sm" onClick={() => setEditor({ section: tab })}><Icon icon={Add01Icon} size={14}/>{t.add}</Button>}</div>
              <ModelTable section={tab} items={arrayObjects(model[tab])} locale={locale} editable={editable} onEdit={(index) => setEditor({ section: tab, index })} onRemove={removeItem}/>
            </TabsContent>)}
          </Tabs>
        </>}
      </main>
    </div>

    <FamilyDialog mode={familyDialog} family={selectedFamily} locale={locale} open={Boolean(familyDialog)} onOpenChange={(open) => { if (!open) setFamilyDialog(undefined) }} onSave={async (input) => {
      if (familyDialog === 'edit') await onAction('update_super_bom_family', { familyId, familyName: input.name, description: input.description })
      else {
        const family = await onAction('create_super_bom_family', { familyCode: input.code, familyName: input.name, description: input.description })
        const createdFamilyId = stringValue(family?.['id'])
        if (createdFamilyId) await onAction('create_super_bom_draft', { familyId: createdFamilyId, version: input.initialVersion, changeSummary: input.description })
      }
      setFamilyDialog(undefined)
    }}/>
    <RevisionDialog open={revisionOpen} onOpenChange={setRevisionOpen} locale={locale} versions={versions} selectedVersionId={versionId} onSave={async (version, baseVersionId, changeSummary) => {
      await onAction('create_super_bom_draft', { familyId, version, baseVersionId, changeSummary })
      setRevisionOpen(false)
    }}/>
    <ModelItemDialog editor={editor} item={editor ? arrayObjects(model[editor.section])[editor.index ?? -1] : undefined} locale={locale} onOpenChange={(open) => { if (!open) setEditor(undefined) }} onSave={(item) => {
      if (!editor) return
      const next = [...arrayObjects(model[editor.section])]
      if (editor.index === undefined) next.push(item); else next[editor.index] = item
      setModel((current) => ({ ...current, [editor.section]: next }))
      setEditor(undefined)
    }}/>
    <AlertDialog open={Boolean(confirm)} onOpenChange={(open) => { if (!open) setConfirm(undefined) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm === 'publish' ? t.publishTitle : confirm === 'delete' ? t.deleteTitle : t.archiveTitle}</AlertDialogTitle><AlertDialogDescription>{confirm === 'publish' ? t.publishBody : confirm === 'delete' ? t.deleteBody : t.archiveBody}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction className={confirm === 'delete' || (confirm === 'archive' && stringValue(selectedFamily?.['status']) === 'active') ? 'qq-destructive-action' : undefined} onClick={() => {
      const current = confirm; setConfirm(undefined)
      if (current === 'publish') void onAction('publish_super_bom_version', { versionId })
      if (current === 'delete') void onAction('delete_super_bom_draft', { versionId })
      if (current === 'archive') void onAction('set_super_bom_family_status', { familyId, familyStatus: stringValue(selectedFamily?.['status']) === 'active' ? 'inactive' : 'active' })
    }}>{confirm === 'publish' ? t.publish : confirm === 'delete' ? t.deleteDraft : stringValue(selectedFamily?.['status']) === 'active' ? t.archive : t.restore}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}

function ModelTable({ section, items, locale, editable, onEdit, onRemove }: { section: ModelSection; items: JsonObject[]; locale: Locale; editable: boolean; onEdit: (index: number) => void; onRemove: (index: number) => void }) {
  const t = createRemoteI18n(COPY, locale).messages
  if (section === 'features') return <Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.code}</TableHead><TableHead>{t.name}</TableHead><TableHead>{t.type}</TableHead><TableHead>{t.required}</TableHead><TableHead>{t.matchMode}</TableHead><TableHead>{t.options}</TableHead>{editable && <TableHead/>}</TableRow></TableHeader><TableBody>{items.map((item, index) => { const policy = objectValue(item['matchPolicy']); const matchMode = stringValue(policy?.['mode']) || 'exact'; const missingPolicy = stringValue(policy?.['missingPolicy']) || (item['required'] === true ? 'block' : 'warn'); return <TableRow key={`${stringValue(item['key'])}-${index}`}><TableCell><code>{stringValue(item['key'])}</code></TableCell><TableCell><strong>{stringValue(item['name'])}</strong><div className="qq-muted">{stringValue(item['description'])}</div></TableCell><TableCell>{stringValue(item['valueType'])}</TableCell><TableCell>{item['required'] === true ? '✓' : '—'}</TableCell><TableCell>{featurePolicyOptionLabel(locale, 'matchMode', matchMode)} · {policy?.['requiredForMatch'] === true ? t.requiredForMatch : featurePolicyOptionLabel(locale, 'missingPolicy', missingPolicy)}</TableCell><TableCell>{arrayObjects(item['options']).map((option) => stringValue(option['label'])).join(', ') || '—'}</TableCell>{editable && <RowActions locale={locale} onEdit={() => onEdit(index)} onRemove={() => onRemove(index)}/>}</TableRow> })}</TableBody></Table>
  if (section === 'featureBindings') return <Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.code}</TableHead><TableHead>{t.sourceKind}</TableHead><TableHead>{t.sourceCategory}</TableHead><TableHead>{t.sourceAttribute}</TableHead><TableHead>{t.confirmationPolicy}</TableHead><TableHead>{t.priority}</TableHead>{editable && <TableHead/>}</TableRow></TableHeader><TableBody>{items.map((item, index) => <TableRow key={`${stringValue(item['featureKey'])}-${stringValue(item['sourceAttributeCode'])}-${index}`}><TableCell><code>{stringValue(item['featureKey'])}</code></TableCell><TableCell>{stringValue(item['sourceKind'])}</TableCell><TableCell>{stringValue(item['sourceCategoryCode']) || '—'}</TableCell><TableCell><code>{stringValue(item['sourceAttributeCode'])}</code></TableCell><TableCell>{stringValue(item['confirmationPolicy']) || 'manual'}</TableCell><TableCell>{numberValue(item['priority'])}</TableCell>{editable && <RowActions locale={locale} onEdit={() => onEdit(index)} onRemove={() => onRemove(index)}/>}</TableRow>)}</TableBody></Table>
  if (section === 'nodes') return <Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.nodeKey}</TableHead><TableHead>{t.parent}</TableHead><TableHead>{t.nodeType}</TableHead><TableHead>{t.description}</TableHead><TableHead>{t.quantity}</TableHead>{editable && <TableHead/>}</TableRow></TableHeader><TableBody>{items.map((item, index) => <TableRow key={`${stringValue(item['nodeKey'])}-${index}`}><TableCell><code>{stringValue(item['nodeKey'])}</code></TableCell><TableCell>{stringValue(item['parentNodeKey']) || '—'}</TableCell><TableCell><Badge variant="outline">{stringValue(item['nodeType']) || 'material'}</Badge></TableCell><TableCell>{stringValue(item['description'])}</TableCell><TableCell>{numberValue(item['quantity']) || 1} {stringValue(item['unit'])}</TableCell>{editable && <RowActions locale={locale} onEdit={() => onEdit(index)} onRemove={() => onRemove(index)}/>}</TableRow>)}</TableBody></Table>
  return <Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.ruleCode}</TableHead><TableHead>{t.name}</TableHead><TableHead>{t.target}</TableHead><TableHead>{t.action}</TableHead><TableHead>{t.priority}</TableHead><TableHead>{t.status}</TableHead>{editable && <TableHead/>}</TableRow></TableHeader><TableBody>{items.map((item, index) => <TableRow key={`${stringValue(item['code'])}-${index}`}><TableCell><code>{stringValue(item['code'])}</code></TableCell><TableCell>{stringValue(item['name'])}</TableCell><TableCell>{stringValue(item['targetNodeKey'])}</TableCell><TableCell><Badge variant="secondary">{stringValue(item['action'])}</Badge></TableCell><TableCell>{numberValue(item['priority'])}</TableCell><TableCell>{item['active'] === false ? t.inactive : t.active}</TableCell>{editable && <RowActions locale={locale} onEdit={() => onEdit(index)} onRemove={() => onRemove(index)}/>}</TableRow>)}</TableBody></Table>
}

function RowActions({ locale, onEdit, onRemove }: { locale: Locale; onEdit: () => void; onRemove: () => void }) { const t = createRemoteI18n(COPY, locale).messages; return <TableCell className="qq-row-actions"><TipButton label={t.edit} onClick={onEdit} icon><Icon icon={PencilIcon} size={14}/></TipButton><TipButton label={t.remove} onClick={onRemove} icon><Icon icon={Delete02Icon} size={14}/></TipButton></TableCell> }

function FamilyDialog({ mode, family, locale, open, onOpenChange, onSave }: { mode?: 'create' | 'edit'; family?: JsonObject; locale: Locale; open: boolean; onOpenChange: (open: boolean) => void; onSave: (value: { code: string; name: string; description: string; initialVersion: string }) => Promise<void> }) {
  const t = createRemoteI18n(COPY, locale).messages
  const [code, setCode] = React.useState(''); const [name, setName] = React.useState(''); const [description, setDescription] = React.useState(''); const [version, setVersion] = React.useState('1.0.0')
  React.useEffect(() => { if (!open) return; setCode(stringValue(family?.['code'])); setName(stringValue(family?.['name'])); setDescription(stringValue(family?.['description'])); setVersion('1.0.0') }, [family, open])
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{mode === 'edit' ? t.editFamily : t.newFamily}</DialogTitle><DialogDescription>{t.familyDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><Field label={t.code}><Input value={code} disabled={mode === 'edit'} onChange={(event) => setCode(event.target.value)}/></Field><Field label={t.name}><Input value={name} onChange={(event) => setName(event.target.value)}/></Field><Field label={t.description}><Textarea value={description} onChange={(event) => setDescription(event.target.value)}/></Field>{mode === 'create' && <Field label={t.initialVersion}><Input value={version} onChange={(event) => setVersion(event.target.value)}/></Field>}</div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={!code.trim() || !name.trim() || (mode === 'create' && !version.trim())} onClick={() => void onSave({ code: code.trim(), name: name.trim(), description: description.trim(), initialVersion: version.trim() })}>{t.save}</Button></DialogFooter></DialogContent></Dialog>
}

function RevisionDialog({ open, onOpenChange, locale, versions, selectedVersionId, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale; versions: JsonObject[]; selectedVersionId: string; onSave: (version: string, baseVersionId: string, summary: string) => Promise<void> }) {
  const t = createRemoteI18n(COPY, locale).messages; const [version, setVersion] = React.useState(''); const [base, setBase] = React.useState(selectedVersionId); const [summary, setSummary] = React.useState('')
  React.useEffect(() => { if (open) { setBase(selectedVersionId); setVersion(''); setSummary('') } }, [open, selectedVersionId])
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{t.newRevision}</DialogTitle><DialogDescription>{t.revisionDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><Field label={t.version}><Input value={version} onChange={(event) => setVersion(event.target.value)}/></Field><Field label={t.baseVersion}><Select value={base} onValueChange={setBase}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{versions.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['version'])} · {stringValue(item['status'])}</SelectItem>)}</SelectContent></Select></Field><Field label={t.summary}><Textarea value={summary} onChange={(event) => setSummary(event.target.value)}/></Field></div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={!version.trim()} onClick={() => void onSave(version.trim(), base, summary.trim())}>{t.create}</Button></DialogFooter></DialogContent></Dialog>
}

function ModelItemDialog({ editor, item, locale, onOpenChange, onSave }: { editor?: { section: ModelSection; index?: number }; item?: JsonObject; locale: Locale; onOpenChange: (open: boolean) => void; onSave: (item: JsonObject) => void }) {
  const t = createRemoteI18n(COPY, locale).messages; const section = editor?.section; const [form, setForm] = React.useState<Record<string, string>>({}); const [flags, setFlags] = React.useState<Record<string, boolean>>({}); const [localError, setLocalError] = React.useState('')
  React.useEffect(() => { if (!editor) return; const policy = objectValue(item?.['matchPolicy']); setLocalError(''); setForm(editorForm(editor.section, item)); setFlags({ required: item?.['required'] === true, requiredForMatch: policy?.['requiredForMatch'] === true, active: item?.['active'] !== false, baseIncluded: item?.['baseIncluded'] === true }) }, [editor, item])
  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const save = () => { try { if (!section) return; onSave(parseEditorForm(section, form, flags)) } catch (cause) { setLocalError(cause instanceof Error ? cause.message : String(cause)) } }
  return <Dialog open={Boolean(editor)} onOpenChange={onOpenChange}><DialogContent className="sm:max-w-xl"><DialogHeader><DialogTitle>{editor?.index === undefined ? t.add : t.edit} {section ? t[section] : ''}</DialogTitle><DialogDescription>{section === 'features' ? t.optionHelp : t.modelDraftHelp}</DialogDescription></DialogHeader>{localError && <div className="qq-alert">{localError}</div>}<div className="qq-dialog-fields qq-editor-fields">{section === 'features' && <>
    <Field label={t.code}><Input value={form.key ?? ''} onChange={(event) => set('key', event.target.value)}/></Field><Field label={t.name}><Input value={form.name ?? ''} onChange={(event) => set('name', event.target.value)}/></Field><Field label={t.description}><Input value={form.description ?? ''} onChange={(event) => set('description', event.target.value)}/></Field><Field label={t.type}><Select value={form.valueType || 'string'} onValueChange={(value) => set('valueType', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['string','number','boolean','enum','multi_enum'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></Field><CheckField label={t.required} checked={flags.required} onChange={(value) => setFlags((current) => ({ ...current, required: value }))}/><Field label={t.matchMode}><Select value={form.matchMode || 'exact'} onValueChange={(value) => set('matchMode', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{FEATURE_POLICY_OPTION_VALUES.matchMode.map((value) => <SelectItem key={value} value={value}>{featurePolicyOptionLabel(locale, 'matchMode', value)}</SelectItem>)}</SelectContent></Select></Field><CheckField label={t.requiredForMatch} checked={flags.requiredForMatch} onChange={(value) => setFlags((current) => ({ ...current, requiredForMatch: value }))}/><Field label={t.matchWeight}><Input type="number" step="any" value={form.matchWeight ?? '1'} onChange={(event) => set('matchWeight', event.target.value)}/></Field><Field label={t.missingPolicy}><Select value={form.missingPolicy || 'warn'} onValueChange={(value) => set('missingPolicy', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{FEATURE_POLICY_OPTION_VALUES.missingPolicy.map((value) => <SelectItem key={value} value={value}>{featurePolicyOptionLabel(locale, 'missingPolicy', value)}</SelectItem>)}</SelectContent></Select></Field><Field label={t.position}><Input type="number" value={form.position ?? '0'} onChange={(event) => set('position', event.target.value)}/></Field>{['enum','multi_enum'].includes(form.valueType) && <Field label={t.options}><Textarea className="qq-code-area" value={form.options ?? ''} onChange={(event) => set('options', event.target.value)}/></Field>}
  </>}{section === 'featureBindings' && <>
    <Field label={t.code}><Input value={form.featureKey ?? ''} onChange={(event) => set('featureKey', event.target.value)}/></Field><Field label={t.sourceKind}><Select value={form.sourceKind || 'drawing_characteristic'} onValueChange={(value) => set('sourceKind', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['drawing_characteristic','document_attribute','excel_attribute'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></Field><Field label={t.sourceCategory}><Input value={form.sourceCategoryCode ?? ''} onChange={(event) => set('sourceCategoryCode', event.target.value)}/></Field><Field label={t.sourceAttribute}><Input value={form.sourceAttributeCode ?? ''} onChange={(event) => set('sourceAttributeCode', event.target.value)}/></Field><Field label={t.confirmationPolicy}><Select value={form.confirmationPolicy || 'manual'} onValueChange={(value) => set('confirmationPolicy', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['manual','trusted_source'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></Field><Field label={t.priority}><Input type="number" value={form.priority ?? '100'} onChange={(event) => set('priority', event.target.value)}/></Field><CheckField label={t.active} checked={flags.active} onChange={(value) => setFlags((current) => ({ ...current, active: value }))}/>
  </>}{section === 'nodes' && <>
    <Field label={t.nodeKey}><Input value={form.nodeKey ?? ''} onChange={(event) => set('nodeKey', event.target.value)}/></Field><Field label={t.parent}><Input value={form.parentNodeKey ?? ''} onChange={(event) => set('parentNodeKey', event.target.value)}/></Field><Field label={t.nodeType}><Select value={form.nodeType || 'material'} onValueChange={(value) => set('nodeType', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['assembly','material','operation'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></Field><Field label={t.description}><Input value={form.description ?? ''} onChange={(event) => set('description', event.target.value)}/></Field><Field label={t.specification}><Input value={form.specification ?? ''} onChange={(event) => set('specification', event.target.value)}/></Field><Field label={t.quantity}><Input type="number" step="any" value={form.quantity ?? '1'} onChange={(event) => set('quantity', event.target.value)}/></Field><Field label={t.unit}><Input value={form.unit ?? 'PC'} onChange={(event) => set('unit', event.target.value)}/></Field><CheckField label={t.baseIncluded} checked={flags.baseIncluded} onChange={(value) => setFlags((current) => ({ ...current, baseIncluded: value }))}/><Field label={t.position}><Input type="number" value={form.position ?? '0'} onChange={(event) => set('position', event.target.value)}/></Field><Field label={t.metadata}><Textarea className="qq-code-area" value={form.metadata ?? '{}'} onChange={(event) => set('metadata', event.target.value)}/></Field>
  </>}{section === 'rules' && <>
    <Field label={t.ruleCode}><Input value={form.code ?? ''} onChange={(event) => set('code', event.target.value)}/></Field><Field label={t.name}><Input value={form.name ?? ''} onChange={(event) => set('name', event.target.value)}/></Field><Field label={t.target}><Input value={form.targetNodeKey ?? ''} onChange={(event) => set('targetNodeKey', event.target.value)}/></Field><Field label={t.action}><Select value={form.action || 'include'} onValueChange={(value) => set('action', value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['include','exclude','replace','derive'].map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent></Select></Field><Field label={t.priority}><Input type="number" value={form.priority ?? '0'} onChange={(event) => set('priority', event.target.value)}/></Field><CheckField label={t.active} checked={flags.active} onChange={(value) => setFlags((current) => ({ ...current, active: value }))}/><Field label={t.condition}><Textarea className="qq-code-area" value={form.condition ?? ''} onChange={(event) => set('condition', event.target.value)}/></Field><Field label={t.payload}><Textarea className="qq-code-area" value={form.payload ?? ''} onChange={(event) => set('payload', event.target.value)}/></Field><Field label={t.explanation}><Input value={form.explanation ?? ''} onChange={(event) => set('explanation', event.target.value)}/></Field>
  </>}</div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button onClick={save}>{t.save}</Button></DialogFooter></DialogContent></Dialog>
}

function editorForm(section: ModelSection, item?: JsonObject): Record<string, string> {
  if (section === 'features') { const policy = objectValue(item?.['matchPolicy']); return { key: stringValue(item?.['key']), name: stringValue(item?.['name']), description: stringValue(item?.['description']), valueType: stringValue(item?.['valueType']) || 'string', matchMode: stringValue(policy?.['mode']) || 'exact', matchWeight: String(numberValue(policy?.['weight']) || 1), missingPolicy: stringValue(policy?.['missingPolicy']) || 'warn', position: String(numberValue(item?.['position'])), options: arrayObjects(item?.['options']).map((option) => `${stringValue(option['code'])} | ${stringValue(option['label'])} | ${displayValue(option['value'])}`).join('\n') } }
  if (section === 'featureBindings') return { featureKey: stringValue(item?.['featureKey']), sourceKind: stringValue(item?.['sourceKind']) || 'drawing_characteristic', sourceCategoryCode: stringValue(item?.['sourceCategoryCode']), sourceAttributeCode: stringValue(item?.['sourceAttributeCode']), priority: String(numberValue(item?.['priority']) || 100), confirmationPolicy: stringValue(item?.['confirmationPolicy']) || 'manual' }
  if (section === 'nodes') return { nodeKey: stringValue(item?.['nodeKey']), parentNodeKey: stringValue(item?.['parentNodeKey']), nodeType: stringValue(item?.['nodeType']) || 'material', description: stringValue(item?.['description']), specification: stringValue(item?.['specification']), quantity: String(numberValue(item?.['quantity']) || 1), unit: stringValue(item?.['unit']) || 'PC', position: String(numberValue(item?.['position'])), metadata: JSON.stringify(objectValue(item?.['metadata']) ?? {}, null, 2) }
  return { code: stringValue(item?.['code']), name: stringValue(item?.['name']), targetNodeKey: stringValue(item?.['targetNodeKey']), action: stringValue(item?.['action']) || 'include', priority: String(numberValue(item?.['priority'])), condition: JSON.stringify(objectValue(item?.['condition']) ?? { factKey: '', operator: 'eq', value: '' }, null, 2), payload: item?.['payload'] ? JSON.stringify(objectValue(item['payload']), null, 2) : '', explanation: stringValue(item?.['explanation']) }
}

function parseEditorForm(section: ModelSection, form: Record<string, string>, flags: Record<string, boolean>): JsonObject {
  if (section === 'features') {
    if (!form.key?.trim() || !form.name?.trim()) throw new Error('Feature key and name are required')
    const options = ['enum','multi_enum'].includes(form.valueType) ? (form.options ?? '').split('\n').filter((line) => line.trim()).map((line, index) => { const [code, label, raw] = line.split('|').map((part) => part.trim()); if (!code || !label || raw === undefined) throw new Error(`Option line ${index + 1} must use code | label | value`); return { code, label, value: parseScalar(raw), position: index, active: true } }) : []
    return { key: form.key.trim(), name: form.name.trim(), description: form.description?.trim() || null, valueType: form.valueType, required: flags.required, matchPolicy: { mode: form.matchMode || 'exact', requiredForMatch: flags.requiredForMatch, weight: Number(form.matchWeight) || 1, missingPolicy: form.missingPolicy || (flags.requiredForMatch ? 'block' : 'warn') }, position: Number(form.position) || 0, options }
  }
  if (section === 'featureBindings') {
    if (!form.featureKey?.trim() || !form.sourceAttributeCode?.trim()) throw new Error('Feature key and source attribute are required')
    return { featureKey: form.featureKey.trim(), sourceKind: form.sourceKind || 'drawing_characteristic', sourceCategoryCode: form.sourceCategoryCode?.trim() || null, sourceAttributeCode: form.sourceAttributeCode.trim(), priority: Number(form.priority) || 100, confirmationPolicy: form.confirmationPolicy || 'manual', active: flags.active }
  }
  if (section === 'nodes') {
    if (!form.nodeKey?.trim() || !form.description?.trim()) throw new Error('Node key and description are required')
    return { nodeKey: form.nodeKey.trim(), parentNodeKey: form.parentNodeKey?.trim() || null, nodeType: form.nodeType, description: form.description.trim(), specification: form.specification?.trim() || null, quantity: Number(form.quantity) || 1, unit: form.unit?.trim() || 'PC', baseIncluded: flags.baseIncluded, position: Number(form.position) || 0, metadata: parseObject(form.metadata || '{}', 'Metadata') }
  }
  if (!form.code?.trim() || !form.name?.trim() || !form.targetNodeKey?.trim()) throw new Error('Rule code, name and target node are required')
  return { code: form.code.trim(), name: form.name.trim(), targetNodeKey: form.targetNodeKey.trim(), action: form.action, priority: Number(form.priority) || 0, active: flags.active, condition: parseObject(form.condition, 'Condition'), payload: form.payload?.trim() ? parseObject(form.payload, 'Payload') : null, explanation: form.explanation?.trim() || null }
}

function modelFromDetail(detail?: JsonObject): JsonObject { return { features: arrayObjects(detail?.['features']).map(cleanFeature), featureBindings: arrayObjects(detail?.['featureBindings']).map(cleanFeatureBinding), nodes: arrayObjects(detail?.['nodes']).map(cleanNode), rules: arrayObjects(detail?.['rules']).map(cleanRule) } }
function cleanFeature(item: JsonObject): JsonObject { const policy = objectValue(item['matchPolicy']); return { key: item['key'], name: item['name'], description: item['description'] ?? null, valueType: item['valueType'], required: item['required'] === true, matchPolicy: { mode: policy?.['mode'] ?? 'exact', requiredForMatch: policy?.['requiredForMatch'] === true, weight: numberValue(policy?.['weight']) || 1, missingPolicy: policy?.['missingPolicy'] ?? (item['required'] === true ? 'block' : 'warn') }, position: numberValue(item['position']), options: arrayObjects(item['options']).map((option) => ({ code: option['code'], label: option['label'], value: option['value'], position: numberValue(option['position']), active: option['active'] !== false })) } }
function cleanFeatureBinding(item: JsonObject): JsonObject { return { featureKey: item['featureKey'], sourceKind: item['sourceKind'], sourceCategoryCode: item['sourceCategoryCode'] ?? null, sourceAttributeCode: item['sourceAttributeCode'], priority: numberValue(item['priority']) || 100, confirmationPolicy: item['confirmationPolicy'] ?? 'manual', active: item['active'] !== false } }
function cleanNode(item: JsonObject): JsonObject { return { nodeKey: item['nodeKey'], parentNodeKey: item['parentNodeKey'] ?? null, nodeType: item['nodeType'], description: item['description'], specification: item['specification'] ?? null, quantity: numberValue(item['quantity']) || 1, unit: item['unit'], baseIncluded: item['baseIncluded'] === true, position: numberValue(item['position']), metadata: objectValue(item['metadata']) ?? {} } }
function cleanRule(item: JsonObject): JsonObject { return { code: item['code'], name: item['name'], priority: numberValue(item['priority']), targetNodeKey: item['targetNodeKey'], action: item['action'], condition: item['condition'], payload: item['payload'] ?? null, active: item['active'] !== false, explanation: item['explanation'] ?? null } }

function VersionBadge({ status, locale }: { status: string; locale: Locale }) { const t = createRemoteI18n(COPY, locale).messages; return <Badge variant={status === 'published' ? 'default' : status === 'draft' ? 'secondary' : 'outline'}>{status === 'published' ? t.published : status === 'draft' ? t.draft : t.retired}</Badge> }
function TipButton({ label, onClick, disabled, icon, children }: { label: string; onClick: () => void | Promise<void>; disabled?: boolean; icon?: boolean; children: React.ReactNode }) { return <Tooltip><TooltipTrigger asChild><Button size={icon ? 'icon-sm' : 'sm'} variant="outline" aria-label={label} disabled={disabled} onClick={() => void onClick()}>{children}</Button></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="qq-field"><Label>{label}</Label>{children}</div> }
function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) { const id = React.useId(); return <div className="qq-checkbox-field"><Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)}/><Label htmlFor={id}>{label}</Label></div> }
function featurePolicyOptionLabel(locale: Locale, group: FeaturePolicyOptionGroup, value: string): string { return (FEATURE_POLICY_OPTION_LABELS[locale][group] as Record<string, string>)[value] ?? value }
function activeVersionLabel(family: JsonObject, fallback: string): string { const active = stringValue(family['activeVersionId']); return stringValue(arrayObjects(family['versions']).find((version) => stringValue(version['id']) === active)?.['version']) || fallback }
function parseScalar(value: string): JsonPrimitive { if (value === 'true') return true; if (value === 'false') return false; if (value === 'null') return null; const number = Number(value); return value !== '' && Number.isFinite(number) ? number : value }
function parseObject(value: string, label: string): JsonObject { try { const parsed: unknown = JSON.parse(value); if (isObject(parsed)) return parsed; throw new Error(`${label} must be a JSON object`) } catch (cause) { throw cause instanceof Error ? cause : new Error(`${label} is invalid`) } }
function displayValue(value: JsonValue | undefined): string { return value === null || value === undefined ? '' : Array.isArray(value) ? value.join(',') : String(value) }
function stableValue(value: JsonValue | undefined): string { return JSON.stringify(canonical(value)) }
function canonical(value: JsonValue | undefined): JsonValue | undefined { if (Array.isArray(value)) return value.map(canonical) as JsonValue[]; if (isObject(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) as JsonObject; return value }
function isObject(value: unknown): value is JsonObject { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }

import { resolvedFeatures } from './model-editor'
import * as React from 'react'
import { Add01Icon, ArrowRight01Icon, Delete02Icon, PencilIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle, Input, Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader,
  TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import {
  featureBindingAliases, groupFeatureBindings, groupFeatureBindingSources,
  hasConfiguredDrawingRule, hasDrawingSourceFile, removeFeatureBindingSource,
  upsertFeatureBindingAliases, type FeatureBindingAliasDraft
} from './extraction-rule-view'

type SourceKind = 'excel_attribute' | 'document_attribute' | 'drawing_characteristic'

interface AliasEditorState {
  mode: 'create' | 'edit'
  featureKey?: string
  sourceKind?: SourceKind
  appendAlias?: boolean
}

interface DeleteTarget {
  featureKey: string
  featureName: string
  sourceKind: SourceKind
  aliases: string[]
}

interface AliasRow {
  id: string
  value: string
}

let aliasRowSequence = 0

export function FeatureBindingEditor({ model, editable, onChange, onOpenDrawingRule, featureKeys }: {
  model: JsonObject
  featureKeys?: string[]
  editable: boolean
  onChange: (model: JsonObject) => void
  onOpenDrawingRule?: (index: number) => void
}) {
  const allItems = objectArray(model['featureBindings'])
  const items = allItems.filter(item => !featureKeys || featureKeys.includes(stringValue(item['featureKey'])))
  const features = resolvedFeatures(model).filter(feature => !featureKeys || featureKeys.includes(stringValue(feature['key'])))
  const [editor, setEditor] = React.useState<AliasEditorState>()
  const [deleteTarget, setDeleteTarget] = React.useState<DeleteTarget>()
  const replace = (next: JsonObject[]) => onChange({ ...model, featureBindings: featureKeys ? [...allItems.filter(item=>!featureKeys.includes(stringValue(item['featureKey']))),...next] : next })

  return <div className={`overflow-hidden rounded-lg border bg-card ${featureKeys ? 'bom-scoped-bindings' : ''}`}>
    <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
      <div>
        <strong className="text-sm">提取规则</strong>
        <p className="mt-0.5 text-xs text-muted-foreground">每种资料类型可维护多个字段别名；任一别名匹配后即可提取到对应对象特征。</p>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant="outline">{items.length} 个字段映射</Badge>
        {editable && <Button size="sm" onClick={() => setEditor({ mode: 'create', featureKey: features.length === 1 ? stringValue(features[0]['key']) : undefined })}><Icon icon={Add01Icon} className="size-4"/>新增规则</Button>}
      </div>
    </div>
    {items.length ? <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow><TableHead>对象特征</TableHead><TableHead>资料类型</TableHead><TableHead>资料中的字段名 / 别名</TableHead><TableHead>规则状态</TableHead><TableHead className="w-48 text-right">操作</TableHead></TableRow></TableHeader>
        <TableBody>{groupFeatureBindings(items).flatMap((featureGroup) => {
          const sourceGroups = groupFeatureBindingSources(featureGroup.bindings)
          const feature = features.find((candidate) => stringValue(candidate['key']) === featureGroup.featureKey)
          const featureName = stringValue(feature?.['name']) || featureGroup.featureKey
          return sourceGroups.map((sourceGroup, sourceIndex) => {
            const sourceKind = sourceGroup.sourceKind as SourceKind
            const drawing = sourceKind === 'drawing_characteristic'
            const aliases = featureBindingAliases(sourceGroup.bindings)
            const firstBinding = sourceGroup.bindings[0]
            const openDrawing = () => onOpenDrawingRule?.(allItems.indexOf(firstBinding.item))
            return <TableRow
              key={`${featureGroup.featureKey}-${sourceKind}`}
              className={drawing ? 'cursor-pointer' : undefined}
              tabIndex={drawing ? 0 : undefined}
              onClick={drawing ? openDrawing : undefined}
              onKeyDown={(event) => {
                if (drawing && (event.key === 'Enter' || event.key === ' ')) {
                  event.preventDefault()
                  openDrawing()
                }
              }}
            >
              {sourceIndex === 0 && <TableCell rowSpan={sourceGroups.length} className="align-middle">
                <strong className="text-sm">{featureName}</strong>
                <p className="font-mono text-xs text-muted-foreground">{featureGroup.featureKey}</p>
              </TableCell>}
              <TableCell><Badge variant={drawing ? 'outline' : 'secondary'}>{sourceKindLabel(sourceKind)}</Badge></TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono text-xs">{aliases.join('、')}</span>
                  {editable && !drawing && <Button
                    size="sm"
                    variant="ghost"
                    onClick={(event) => {
                      event.stopPropagation()
                      setEditor({ mode: 'edit', featureKey: featureGroup.featureKey, sourceKind, appendAlias: true })
                    }}
                  ><Icon icon={Add01Icon} className="size-4"/>添加别名</Button>}
                </div>
              </TableCell>
              <TableCell>{drawing
                ? <span className="inline-flex items-center gap-1 text-sm text-primary">{drawingRuleStatus(firstBinding.item)}<Icon icon={ArrowRight01Icon} className="size-4"/></span>
                : <span className="text-sm text-muted-foreground">按字段名提取 · {aliases.length} 个别名</span>}
              </TableCell>
              <TableCell onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <div className="flex justify-end gap-1">
                  {drawing
                    ? <Button size="sm" variant="outline" onClick={openDrawing}>{editable ? '配置图纸规则' : '查看图纸规则'}</Button>
                    : editable && <Button size="sm" variant="outline" onClick={() => setEditor({ mode: 'edit', featureKey: featureGroup.featureKey, sourceKind })}><Icon icon={PencilIcon} className="size-4"/>编辑别名</Button>}
                  {editable && <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={`删除${featureName}的${sourceKindLabel(sourceKind)}提取规则`}
                    onClick={() => setDeleteTarget({ featureKey: featureGroup.featureKey, featureName, sourceKind, aliases })}
                  ><Icon icon={Delete02Icon} className="size-4"/></Button>}
                </div>
              </TableCell>
            </TableRow>
          })
        })}</TableBody>
      </Table>
    </div> : <div className="grid min-h-56 place-items-center px-6 text-center text-sm text-muted-foreground">
      {editable ? '暂无提取规则。点击“新增规则”为对象特征配置资料字段。' : '当前版本暂无提取规则。'}
    </div>}
    <FieldAliasDialog
      editor={editor}
      items={items}
      features={features}
      onOpenChange={(open) => !open && setEditor(undefined)}
      onSave={(draft) => {
        replace(upsertFeatureBindingAliases(items, draft, editor?.mode === 'create' ? 'merge' : 'replace'))
        setEditor(undefined)
      }}
    />
    <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除这条提取规则？</AlertDialogTitle>
          <AlertDialogDescription>{deleteTarget
            ? `将从“${deleteTarget.featureName}”中移除 ${sourceKindLabel(deleteTarget.sourceKind)} 规则及其 ${deleteTarget.aliases.length} 个字段别名。变更将在保存模型后生效。`
            : ''}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
            if (!deleteTarget) return
            replace(removeFeatureBindingSource(items, deleteTarget.featureKey, deleteTarget.sourceKind))
            setDeleteTarget(undefined)
          }}>删除规则</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
}

function FieldAliasDialog({ editor, items, features, onOpenChange, onSave }: {
  editor?: AliasEditorState
  items: JsonObject[]
  features: JsonObject[]
  onOpenChange: (open: boolean) => void
  onSave: (draft: FeatureBindingAliasDraft) => void
}) {
  const [featureKey, setFeatureKey] = React.useState('')
  const [sourceKind, setSourceKind] = React.useState<SourceKind>('excel_attribute')
  const [aliases, setAliases] = React.useState<AliasRow[]>([])
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    if (!editor) return
    const nextFeatureKey = editor.featureKey || stringValue(features[0]?.['key'])
    const nextSourceKind = editor.sourceKind || 'excel_attribute'
    const existing = bindingsFor(items, nextFeatureKey, nextSourceKind)
    const values = editor.mode === 'edit' ? featureBindingAliases(existing) : []
    setFeatureKey(nextFeatureKey)
    setSourceKind(nextSourceKind)
    setAliases([
      ...values.map(aliasRow),
      ...(editor.appendAlias || !values.length ? [aliasRow('')] : [])
    ])
    setError('')
  }, [editor])

  const drawing = sourceKind === 'drawing_characteristic'
  const feature = features.find((candidate) => stringValue(candidate['key']) === featureKey)
  const existingAliases = editor?.mode === 'create' ? featureBindingAliases(bindingsFor(items, featureKey, sourceKind)) : []
  const save = () => {
    try {
      if (!featureKey) throw new Error('请选择对象特征。')
      if (drawing && existingAliases.length) throw new Error('该对象特征已有图纸规则，请从列表中配置。')
      onSave({ featureKey, sourceKind, aliases: aliases.map((item) => item.value) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '字段别名无效。')
    }
  }

  return <Dialog open={Boolean(editor)} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{editor?.mode === 'create' ? '新增提取规则' : drawing ? '编辑图纸规则名称' : '编辑字段别名'}</DialogTitle>
        <DialogDescription>{drawing
          ? '先定义图纸中的业务名称，保存后再配置图纸资料和定位方式。'
          : '资料中任意一个字段名匹配，即可提取到这个对象特征。'}</DialogDescription>
      </DialogHeader>
      {error && <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
      <div className="grid gap-4 py-1">
        {editor?.mode === 'create' ? <div className="grid gap-4 sm:grid-cols-2">
          <Field label="对象特征"><Select value={featureKey} onValueChange={setFeatureKey}><SelectTrigger><SelectValue placeholder="选择对象特征"/></SelectTrigger><SelectContent>{features.map((item) => <SelectItem key={stringValue(item['key'])} value={stringValue(item['key'])}>{stringValue(item['name'])} · {stringValue(item['key'])}</SelectItem>)}</SelectContent></Select></Field>
          <Field label="资料类型"><Select value={sourceKind} onValueChange={(value) => { setSourceKind(value as SourceKind); setAliases([aliasRow('')]); setError('') }}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="excel_attribute">Excel</SelectItem><SelectItem value="document_attribute">文档</SelectItem><SelectItem value="drawing_characteristic">图纸</SelectItem></SelectContent></Select></Field>
        </div> : <div className="flex items-center justify-between rounded-md border bg-muted/20 px-3 py-2">
          <div><strong className="text-sm">{stringValue(feature?.['name']) || featureKey}</strong><p className="font-mono text-xs text-muted-foreground">{featureKey}</p></div>
          <Badge variant={drawing ? 'outline' : 'secondary'}>{sourceKindLabel(sourceKind)}</Badge>
        </div>}
        {editor?.mode === 'create' && existingAliases.length > 0 && !drawing && <p className="text-xs text-muted-foreground">当前已有 {existingAliases.length} 个别名：{existingAliases.join('、')}。新增内容会自动去重并合并。</p>}
        {drawing
          ? <Field label="图纸中的特征名称"><Input value={aliases[0]?.value ?? ''} onChange={(event) => setAliases([aliases[0] ? { ...aliases[0], value: event.target.value } : aliasRow(event.target.value)])} placeholder="例如：安装法兰止口半径"/></Field>
          : <div className="rounded-lg border">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <div><strong className="text-sm">字段别名</strong><p className="text-xs text-muted-foreground">填写资料中可能出现的列名、标题或属性名。</p></div>
              <Button size="sm" variant="outline" onClick={() => setAliases((current) => [...current, aliasRow('')])}><Icon icon={Add01Icon} className="size-4"/>添加别名</Button>
            </div>
            <div className="grid gap-2 p-3">{aliases.map((alias, index) => <div key={alias.id} className="grid grid-cols-[1fr_auto] gap-2">
              <Input aria-label={`字段别名 ${index + 1}`} value={alias.value} onChange={(event) => setAliases((current) => current.map((item) => item.id === alias.id ? { ...item, value: event.target.value } : item))} placeholder="例如：额定功率、功率(kW)"/>
              <Button size="icon-sm" variant="ghost" aria-label={`删除字段别名 ${index + 1}`} onClick={() => setAliases((current) => current.filter((item) => item.id !== alias.id))}><Icon icon={Delete02Icon} className="size-4"/></Button>
            </div>)}</div>
          </div>}
      </div>
      <DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button><Button onClick={save}>{editor?.mode === 'create' ? '添加到草稿' : '保存别名'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}

function bindingsFor(items: JsonObject[], featureKey: string, sourceKind: SourceKind) {
  const group = groupFeatureBindings(items).find((candidate) => candidate.featureKey === featureKey)
  if (!group) return []
  return groupFeatureBindingSources(group.bindings).find((candidate) => candidate.sourceKind === sourceKind)?.bindings ?? []
}

function drawingRuleStatus(binding: JsonObject) {
  if (hasConfiguredDrawingRule(binding) && hasDrawingSourceFile(binding)) return '已配置取值规则'
  if (hasConfiguredDrawingRule(binding)) return '待上传图纸'
  return '配置图纸规则'
}

function sourceKindLabel(value: SourceKind | string) {
  return ({ drawing_characteristic: '图纸', document_attribute: '文档', excel_attribute: 'Excel' } as Record<string, string>)[value] ?? value
}

function aliasRow(value: string): AliasRow {
  aliasRowSequence += 1
  return { id: `field-alias-${aliasRowSequence}`, value }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>
}

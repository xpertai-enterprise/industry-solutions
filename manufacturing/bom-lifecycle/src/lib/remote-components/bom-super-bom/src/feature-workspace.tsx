import * as React from 'react'
import {
  Add01Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  FolderClosedIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Search01Icon,
  SlidersHorizontalIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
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
} from '@xpert-ai/plugin-shadcn-ui'
import {
  objectArray,
  objectValue,
  numberValue,
  stringValue,
  remoteBridge,
  type JsonObject,
} from '../../bom-lifecycle-flow/src/bridge'
import { superBomModelSchema } from '../../../domain/super-bom-model'
import { semanticCategoryLabel, requirementCategoryLabel, superBomFieldLabel } from '../../../domain/super-bom-labels'
import { featureTreeRows, visibleFeatureTreeRows, featureOwnerTargets, type FeatureViewMode, type FeatureTreeRow, type OwnerTarget } from './feature-workspace-model'
import { FeatureInspector, type InspectorTab } from './feature-inspector'
import { ModelSectionEditor, type ModelSection } from './model-editor'
import { createTreeI18n } from './tree-i18n'
import { availableValuesText } from './feature-options'
import { ImportErrorAlert } from './import-error-alert'
import { FeatureOptionsImport } from './feature-options-import'
import { useInspectorResize } from './use-inspector-resize'

export function FeatureWorkspace({
  model,
  editable,
  reviewEditable,
  onChange,
  onDirty,
  guard,
  versionId,
  revision,
  onChanged,
  locale,
}: {
  model: JsonObject
  editable: boolean
  reviewEditable: boolean
  onChange: (model: JsonObject) => void
  onDirty: (dirty: boolean) => void
  guard: (action: () => void) => void
  versionId: string
  revision: number
  onChanged: () => Promise<void>
  locale: string
}) {
  const i18n = React.useMemo(() => createTreeI18n(locale), [locale]),
    { t } = i18n
  const [search, setSearch] = React.useState(''),
    [category, setCategory] = React.useState('all'),
    [viewMode, setViewMode] = React.useState<FeatureViewMode>('structure'),
    [pendingOnly, setPendingOnly] = React.useState(false),
    [closed, setClosed] = React.useState(new Set<string>())
  const [editor, setEditor] = React.useState<{ item: FeatureTreeRow; fresh?: boolean; token: number }>(),
    [tab, setTab] = React.useState<InspectorTab>('definition'),
    [error, setError] = React.useState('')
  const [importError, setImportError] = React.useState('')
  const [datasets, setDatasets] = React.useState<JsonObject[]>([]),
    [summary, setSummary] = React.useState<JsonObject[]>([]),
    [sourceLoading, setSourceLoading] = React.useState(false)
  const [classEditor, setClassEditor] = React.useState<{ fresh: boolean; value: JsonObject }>(),
    [catalog, setCatalog] = React.useState<ModelSection>()
  const resize = useInspectorResize()
  const tableRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const scroll = tableRef.current
    const header = scroll?.querySelector('thead')
    if (!scroll || !header) return
    const update = () => scroll.style.setProperty('--bom-tree-header-height', `${header.getBoundingClientRect().height}px`)
    const observer = new ResizeObserver(update)
    observer.observe(header)
    update()
    return () => observer.disconnect()
  }, [])
  const mainRef = React.useRef<HTMLElement>(null)
  const [narrow, setNarrow] = React.useState(false)
  React.useEffect(() => {
    const query = window.matchMedia('(max-width:1099px)')
    const update = () => setNarrow(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const inspectorOpen = Boolean(editor)
  React.useEffect(() => {
    if (mainRef.current) mainRef.current.inert = inspectorOpen && narrow
    if (inspectorOpen && narrow) {
      mainRef.current?.parentElement?.querySelector<HTMLButtonElement>('.bom-tree-inspector button')?.focus()
    }
  }, [inspectorOpen, narrow])
  React.useEffect(() => {
    let active = true
    setSourceLoading(true)
    setSummary([])
    setDatasets([])
    void remoteBridge
      .requestData({ parameters: { table: 'source', versionId } })
      .then(async (result) => {
        if (!active) return
        const ds = objectArray(result['items'])
        setDatasets(ds)
        const counts = await Promise.all(
          ds.map((d) =>
            remoteBridge.requestData({
              parameters: { table: 'source', versionId, datasetId: stringValue(d['id']), kind: 'feature_summary' },
            }),
          ),
        )
        if (active) setSummary(counts.flatMap((r) => objectArray(r['items'])))
      })
      .catch((cause) => active && setError(String(cause)))
      .finally(() => active && setSourceLoading(false))
    return () => {
      active = false
    }
  }, [versionId, revision])
  const pending = new Set(summary.filter((r) => numberValue(r['pending']) > 0).map((r) => stringValue(r['definitionRef'])))
  const filtered = Boolean(search) || category !== 'all' || pendingOnly
  const allRows = featureTreeRows(model, search, category, pendingOnly ? pending : undefined, viewMode),
    rows = visibleFeatureTreeRows(allRows, closed, Boolean(search) || category !== 'all' || pendingOnly)
  const definitions = objectArray(model['featureDefinitions']),
    assignments = objectArray(model['featureAssignments'])
  const open = (item: FeatureTreeRow, nextTab: InspectorTab = 'definition', fresh = false) =>
    guard(() => {
      setEditor({ item: structuredClone(item), fresh, token: Date.now() })
      setTab(nextTab)
      setError('')
    })
  const change = (next: JsonObject) => {
    const result = superBomModelSchema.safeParse(next)
    if (!result.success) {
      setError(result.error.issues.map((issue) => issue.message).join('；'))
      return false
    }
    onChange(JSON.parse(JSON.stringify(result.data)))
    setError('')
    return true
  }
  const create = (target: OwnerTarget) => {
    if(target.kind==='unassigned')target={kind:'root',ref:'root',name:'整机'}
    const category = objectArray(model['requirementCategories'])[0],
      key = `${target.ref}_${crypto.randomUUID().slice(0, 8)}`
    open(
      {
        id: `feature:${key}`,
        target,
        depth: (target.depth || 0) + 1,
        feature: {
          definition: {
            key,
            name: '',
            revision: 1,
            categoryKey: stringValue(category?.['code']),
            requirementCategoryCode: stringValue(category?.['code']),
            valueType: 'string',
            purposes: ['display'],
            aliases: [],
            options: [],
            evidenceIds: [],
          },
        },
      },
      'definition',
      true,
    )
  }
  const editClass = (item?: FeatureTreeRow, child = false) =>
    guard(() => {
      const existing = item && !child ? objectArray(model['objectClasses']).find((c) => c['key'] === item.target.ref) : undefined
      setClassEditor({
        fresh: !existing,
        value: existing
          ? structuredClone(existing)
          : {
              key: '',
              name: '',
              revision: 1,
              featureDefinitionRefs: [],
              evidenceIds: [],
              ...(child && item ? { parentClassId: item.target.ref } : {}),
            },
      })
    })
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const categoryName = (key: string) =>
    stringValue(objectArray(model['requirementCategories']).find((c) => c['code'] === key)?.['name']) || semanticCategoryLabel(key)
  const constraint = (definition: JsonObject, assignment?: JsonObject) => {
    const domain = objectValue(assignment?.['valueConstraint']) || objectValue(definition['valueDomain'])
    if (domain && (domain['minimum'] !== undefined || domain['maximum'] !== undefined))
      return `${domain['minimum'] ?? '…'} – ${domain['maximum'] ?? '…'}`
    return t('unset')
  }
  function keyboard(event: React.KeyboardEvent<HTMLTableRowElement>, row: FeatureTreeRow, index: number) {
    if (event.target !== event.currentTarget) return
    let targetIndex = index
    if (event.key === 'ArrowDown') targetIndex = Math.min(rows.length - 1, index + 1)
    else if (event.key === 'ArrowUp') targetIndex = Math.max(0, index - 1)
    else if (event.key === 'Home') targetIndex = 0
    else if (event.key === 'End') targetIndex = rows.length - 1
    else if (event.key === 'ArrowRight' && !row.feature) {
      if (!filtered && closed.has(row.id)) toggle(row.id)
      else targetIndex = Math.min(rows.length - 1, index + 1)
    } else if (event.key === 'ArrowLeft') {
      if (!filtered && !row.feature && !closed.has(row.id)) toggle(row.id)
      else
        targetIndex = Math.max(
          0,
          rows.findIndex((r) => r.id === row.parent),
        )
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (row.feature) open(row)
      else if (!filtered) toggle(row.id)
    } else return
    event.preventDefault()
    tableRef.current?.querySelectorAll<HTMLTableRowElement>('tbody tr')[targetIndex]?.focus()
  }
  const toolbar = (<header className="bom-tree-toolbar" data-testid="super-bom-feature-toolbar">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-48 max-w-md flex-1">
            <Icon icon={Search01Icon} size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-9"
              aria-label={t('search')}
              placeholder={t('search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Select value={viewMode} onValueChange={value => guard(() => {
            if (value !== 'structure' && value !== 'classes' && value !== 'roles') return
            setViewMode(value); setEditor(undefined)
          })}>
            <SelectTrigger size="sm" className="w-36" aria-label={t('viewMode')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="structure">{t('structureView')}</SelectItem>
              <SelectItem value="classes">{t('classesView')}</SelectItem>
              <SelectItem value="roles">{t('rolesView')}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger size="sm" className="w-36" aria-label={t('category')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('allCategories')}</SelectItem>
              {objectArray(model['requirementCategories']).map((c) => (
                <SelectItem key={stringValue(c['code'])} value={stringValue(c['code'])}>
                  {requirementCategoryLabel(stringValue(c['code']),stringValue(c['name']))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex items-center gap-2 whitespace-nowrap text-sm">
            <Checkbox
              checked={pendingOnly}
              disabled={sourceLoading}
              onCheckedChange={(value) => setPendingOnly(value === true)}
            />
            {t('pendingOnly')}
          </label>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
          <FeatureOptionsImport onError={setImportError} model={model} editable={editable} onChange={onChange} guard={action => guard(() => { setEditor(undefined); action() })} i18n={i18n}/>
          {editable && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-8" variant="outline">
                  <Icon icon={Add01Icon} size={16} />
                  {t('add')}
                  <Icon icon={ArrowDown01Icon} size={14} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => create(editor?.item.target || { kind: 'root', ref: 'root', name: '整机' })}>
                  {t('addFeature')}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => editClass()}>{t('addClass')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCatalog('requirementCategories')}>{t('manageCategories')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          </div>
        </header>)
  return (
    <div ref={resize.workspaceRef}
      className={`bom-tree-workspace ${editor ? 'with-inspector' : ''} ${resize.resizing ? 'is-resizing' : ''}`}
      style={{ '--bom-inspector-width': `${resize.width}px` } as React.CSSProperties}>
      <section ref={mainRef} className="bom-tree-main">
        {toolbar}
        {importError && <div className="shrink-0 px-4 py-3 md:px-6"><ImportErrorAlert message={importError} onDismiss={() => setImportError('')} i18n={i18n}/></div>}
          {error && (
          <p role="alert" className="px-6 pb-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <div ref={tableRef} className="bom-tree-table-scroll">
          <Table role="treegrid" aria-label={t('title')} className="bom-object-feature-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t('objectFeature')}</TableHead>
                <TableHead>{t('category')}</TableHead>
                <TableHead>{t('typeUnit')}</TableHead>
                <TableHead>{t('availableValues')}</TableHead>
                <TableHead>{t('constraint')}</TableHead>
                <TableHead>{t('extraction')}</TableHead>
                <TableHead>{t('sourceReview')}</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">{t('actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => {
                const feature = row.feature,
                  definition = feature?.definition,
                  featureKey = stringValue(definition?.['key']),
                  ownAssignments = assignments.filter((a) => a['definitionRef'] === featureKey),
                  rules = objectArray(model['featureBindings']).filter((b) =>
                    ownAssignments.some((a) => a['key'] === b['featureKey']),
                  ),
                  counts = summary.filter((s) => s['definitionRef'] === featureKey),
                  total = counts.reduce((v, s) => v + numberValue(s['total']), 0),
                  pendingCount = counts.reduce((v, s) => v + numberValue(s['pending']), 0)
                return (
                  <TableRow
                    key={row.id}
                    tabIndex={0}
                    aria-level={row.depth + 1}
                    aria-expanded={!feature ? filtered || !closed.has(row.id) : undefined}
                    aria-selected={editor?.item.id === row.id}
                    data-object={!feature || undefined}
                    data-owner={row.id}
                    data-feature-kind={feature ? feature.usage ? 'reference' : feature.inherited ? 'inherited' : 'own' : undefined}
                    onKeyDown={(event) => keyboard(event, row, index)}
                    onClick={() => feature ? open(row) : !filtered && toggle(row.id)}
                  >
                    <TableCell style={{ paddingLeft: 16 + row.depth * 20 }}>
                      <div className="flex items-center gap-2">
                        {!feature ? (
                          <>
                            <button
                              className="flex size-6 shrink-0 items-center justify-center"
                              disabled={filtered}
                              aria-label={t(!filtered && closed.has(row.id) ? 'expand' : 'collapse', { name: row.target.name })}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggle(row.id)
                              }}
                            >
                              {!filtered && closed.has(row.id) ? <Icon icon={ArrowRight01Icon} size={16} /> : <Icon icon={ArrowDown01Icon} size={16} />}
                            </button>
                            <Icon icon={FolderClosedIcon} size={17} className="shrink-0 text-muted-foreground" />
                            <strong>{row.target.name}</strong>
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              {new Set(allRows.filter(r => r.feature && r.parent === row.id).map(r => r.feature!.definition['key'])).size}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="w-2 shrink-0" />
                            <div className="min-w-0">
                              <button
                                className="text-left font-medium"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  open(row)
                                }}
                              >
                                {stringValue(definition?.['name'])}
                              </button>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>{t(feature.usage ? 'referenced' : feature.inherited ? 'inherited' : 'own')}</span>
                                <code className="break-all text-[10px]">{featureKey}</code>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    </TableCell>
                    {feature ? (
                      <>
                        <TableCell>{categoryName(stringValue(definition?.['categoryKey']))}</TableCell>
                        <TableCell>
                          {superBomFieldLabel('valueType', stringValue(definition?.['valueType']))}
                          <span className="ml-1 text-muted-foreground">{stringValue(definition?.['unit'])}</span>
                        </TableCell>
                        <TableCell><span className="block truncate" title={availableValuesText(feature.definition)}>{availableValuesText(feature.definition) || t('unset')}</span></TableCell>
                        <TableCell>{constraint(feature.definition, feature.assignment)}</TableCell>
                        <TableCell>
                          <button
                            className="bom-table-link"
                            onClick={(event) => {
                              event.stopPropagation()
                              open(row, 'extraction')
                            }}
                          >
                            {rules.length ? t('ruleCount', { count: rules.length }) : t('noRule')}
                          </button>
                        </TableCell>
                        <TableCell>
                          <button
                            className={`bom-table-link ${pendingCount ? 'text-amber-700 dark:text-amber-400' : ''}`}
                            onClick={(event) => {
                              event.stopPropagation()
                              open(row, 'source')
                            }}
                          >
                            {sourceLoading
                              ? t('loading')
                              : pendingCount
                                ? t('pending', { count: i18n.formatNumber(pendingCount) })
                                : total
                                  ? t('sources', { count: i18n.formatNumber(total) })
                                  : t('inspectSource')}
                          </button>
                        </TableCell>
                      </>
                    ) : (
                      <TableCell colSpan={6}>
                        <span className="text-xs font-normal text-muted-foreground">
                          {superBomFieldLabel('ownerKind', row.target.kind)}
                          {(() => {
                            const node = objectArray(model['nodes']).find(n => n['nodeKey'] === row.target.nodeRef)
                            const cls = objectArray(model['objectClasses']).find(c => c['key'] === node?.['objectClassRef'])
                            const role = objectArray(model['componentRoles']).find(r => r['key'] === node?.['componentRoleRef'])
                            const features = allRows.filter(r => r.feature && r.parent === row.id).map(r => r.feature!)
                            return <span className="ml-3 inline-flex flex-wrap gap-x-3 gap-y-1">
                              {cls && <span>{t('associatedClass', { name: stringValue(cls['name']) })}</span>}
                              {role && <span>{t('associatedRole', { name: stringValue(role['name']) })}</span>}
                              {!!features.length && <span>{t('featureCounts', {
                                own: new Set(features.filter(f => !f.usage && !f.inherited).map(f => f.definition['key'])).size,
                                inherited: new Set(features.filter(f => !f.usage && f.inherited).map(f => f.definition['key'])).size,
                                referenced: new Set(features.filter(f => f.usage).map(f => f.definition['key'])).size,
                              })}</span>}
                            </span>
                          })()}
                        </span>
                      </TableCell>
                    )}
                    <TableCell onClick={(event) => event.stopPropagation()}>
                      {feature ? (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${t('definition')} · ${stringValue(definition?.['name'])}`}
                          onClick={() => open(row)}
                        >
                          <Icon icon={PencilIcon} size={15} />
                        </Button>
                      ) : (
                        editable && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`${t('actions')} · ${row.target.name}`}>
                                <Icon icon={MoreHorizontalIcon} size={17} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => create(row.target)}>{t('addFeature')}</DropdownMenuItem>
                              {row.target.kind === 'object_class' && (
                                <>
                                  <DropdownMenuItem onSelect={() => editClass(row)}>{t('editClass')}</DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => editClass(row, true)}>{t('addChild')}</DropdownMenuItem>
                                </>
                              )}
                              {row.target.kind === 'component_role' && (
                                <DropdownMenuItem onSelect={() => setCatalog('componentRoles')}>
                                  {t('editClass')}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          {!rows.length && <p className="p-12 text-center text-sm text-muted-foreground">{t('noRows')}</p>}
        </div>
        <footer className="bom-tree-footer">
          <Icon icon={SlidersHorizontalIcon} size={14} />
          {t('summary', { objects: featureTreeRows(model, '', 'all', undefined, viewMode).filter((r) => !r.feature).length, features: definitions.length })}
        </footer>
      </section>
      {editor && !narrow && <div className="bom-inspector-resize" role="separator" tabIndex={0}
        aria-label={t('resizeInspector')} aria-orientation="vertical"
        aria-valuemin={resize.min} aria-valuemax={resize.max} aria-valuenow={resize.width}
        {...resize.handleProps} />}
      {editor && (
        <FeatureInspector
          key={editor.token}
          item={editor.item}
          fresh={editor.fresh}
          tab={tab}
          onTab={nextTab=>tab==='source'?guard(()=>{setTab(nextTab);onDirty(false)}):setTab(nextTab)}
          model={model}
          editable={editable && !editor.item.feature?.usage && !editor.item.feature?.inherited}
          reviewEditable={reviewEditable && !editor.item.feature?.usage && !editor.item.feature?.inherited}
          onEditOrigin={editable && (editor.item.feature?.usage || editor.item.feature?.inherited) ? () => {
            const assignment = editor.item.feature?.assignment
            const target = featureOwnerTargets(model).find(t => t.kind === assignment?.['ownerKind'] && t.ref === assignment?.['ownerRef'])
            if (target && editor.item.feature) open({ ...editor.item, id: `origin:${assignment?.['key']}`, target,
              feature: { definition: editor.item.feature.definition, assignment } })
          } : undefined}
          onChange={(next) => {
            onChange(next)
            if (editor.fresh) {
              setEditor(undefined)
              onDirty(false)
            }
          }}
          onDirty={onDirty}
          guard={guard}
          onClose={() =>
            guard(() => {
              setEditor(undefined)
              onDirty(false)
            })
          }
          onCategories={() => setCatalog('requirementCategories')}
          versionId={versionId}
          revision={revision}
          datasets={datasets}
          onChanged={onChanged}
          i18n={i18n}
        />
      )}
      <Dialog open={Boolean(classEditor)} onOpenChange={(open) => !open && setClassEditor(undefined)}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
          <DialogHeader className="px-4 pb-3 pt-4 pr-12">
            <DialogTitle>{t(classEditor?.fresh ? 'addClass' : 'editClass')}</DialogTitle>
            <DialogDescription>{t('immutable')}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <div className="grid gap-4 px-4 pb-4">
              {classEditor && (
                <>
                  {(['key', 'name'] as const).map((key) => (
                    <label key={key} className="grid gap-2 text-sm">
                      {t(key === 'key' ? 'code' : 'name')}
                      <Input
                        disabled={key === 'key' && !classEditor.fresh}
                        value={stringValue(classEditor.value[key])}
                        onChange={(event) =>
                          setClassEditor({ ...classEditor, value: { ...classEditor.value, [key]: event.target.value } })
                        }
                      />
                    </label>
                  ))}
                  <label className="grid gap-2 text-sm">
                    {t('parent')}
                    <Select
                      value={stringValue(classEditor.value['parentClassId']) || '__top'}
                      onValueChange={(value) =>
                        setClassEditor({
                          ...classEditor,
                          value: { ...classEditor.value, parentClassId: value === '__top' ? undefined : value },
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__top">{t('top')}</SelectItem>
                        {objectArray(model['objectClasses'])
                          .filter((c) => c['key'] !== classEditor.value['key'])
                          .map((c) => (
                            <SelectItem key={stringValue(c['key'])} value={stringValue(c['key'])}>
                              {stringValue(c['name'])}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          </div>
          <DialogFooter className="m-0 px-4 pb-4 pt-2">
            {classEditor && !classEditor.fresh && (
              <Button
                variant="destructive"
                onClick={() => {
                  if (
                    change({
                      ...model,
                      objectClasses: objectArray(model['objectClasses']).filter((c) => c['key'] !== classEditor.value['key']),
                    })
                  )
                    setClassEditor(undefined)
                }}
              >
                {t('remove')}
              </Button>
            )}
            <Button variant="outline" onClick={() => setClassEditor(undefined)}>
              {t('cancel')}
            </Button>
            <Button
              onClick={() => {
                if (!classEditor) return
                const classes = objectArray(model['objectClasses'])
                if (
                  change({
                    ...model,
                    objectClasses: classEditor.fresh
                      ? [...classes, classEditor.value]
                      : classes.map((c) => (c['key'] === classEditor.value['key'] ? classEditor.value : c)),
                  })
                )
                  setClassEditor(undefined)
              }}
            >
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(catalog)} onOpenChange={(open) => !open && setCatalog(undefined)}>
        <DialogContent className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="px-4 pb-3 pt-4 pr-12">
            <DialogTitle>{t('manageCategories')}</DialogTitle>
            <DialogDescription>{t('immutable')}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <div className="px-4 pb-4">
              {catalog && <ModelSectionEditor section={catalog} model={model} editable={editable} onChange={onChange} />}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

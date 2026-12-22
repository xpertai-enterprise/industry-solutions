import * as React from 'react'
import { ArrowLeft02Icon, MinusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  cn
} from '@xpert-ai/shadcn-ui'
import { ConfirmationDialog } from './confirmation-dialog'
import type { DrawingMaterialLocale } from './i18n'
import { registryText, type RegistryText } from './registry-i18n'
import { RegistryExcelImport } from './registry-excel-import'
import {
  RegistryCategoryPurposeBadge,
  registryCategoryPurposeLabel
} from './registry-category-purpose'
import {
  DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE,
  isDrawingMaterialCategoryPurpose,
  type DrawingMaterialCategoryPurpose
} from '../../../drawing-material/drawing-category-purpose'

export type RegistryPrimitive = string | number | boolean | null
export type RegistryValue = RegistryPrimitive | RegistryObject | RegistryValue[]
export interface RegistryObject {
  [key: string]: RegistryValue | undefined
}

export type RegistryResource =
  | 'categories'
  | 'overview'
  | 'attributes'
  | 'rules'
  | 'versions'
  | 'version_diff'
  | 'mappings'
  | 'sync_runs'
  | 'audit'
  | 'proposals'

export interface RegistryQuery {
  page: number
  pageSize: number
  search?: string
  resource: RegistryResource
  categoryCode?: string
  version?: string
  compareVersion?: string
  target?: string
  status?: string
}

export interface RegistryMeta extends RegistryObject {
  categoryCount?: number
  activeCategoryCount?: number
  draftCount?: number
  pendingProposalCount?: number
  syncWarningCount?: number
  recentSyncFailureCount?: number
  categoryCode?: string
  activeVersion?: string
  draftVersion?: string
  revision?: number
  canManageRegistry?: boolean
}

export interface RegistryData {
  items: RegistryObject[]
  total: number
  page: number
  pageSize: number
  registry: RegistryMeta
}

interface RegistryWorkbenchProps {
  locale: DrawingMaterialLocale
  description: string
  ready: boolean
  refreshToken: number
  requestData: (query: RegistryQuery) => Promise<RegistryData>
  executeAction: (actionKey: string, input: RegistryObject, targetId?: string) => Promise<RegistryObject>
  executeFileAction: (file: File) => Promise<RegistryObject>
  downloadExcelTemplate: () => Promise<void>
  onError: (message: string) => void
}

const RESOURCES: { value: Exclude<RegistryResource, 'categories' | 'version_diff'>; label: keyof RegistryText }[] = [
  { value: 'overview', label: 'overview' },
  { value: 'attributes', label: 'attributes' },
  { value: 'rules', label: 'rules' },
  { value: 'versions', label: 'versions' }
]

const VALUE_TYPES = ['string', 'number', 'boolean', 'enum', 'dimension', 'tolerance', 'object', 'list']
const RULE_TYPES = ['unit_conversion', 'enum_mapping', 'compare', 'count', 'sum', 'derive']

export function RegistryWorkbench({
  locale,
  description,
  ready,
  refreshToken,
  requestData,
  executeAction,
  executeFileAction,
  downloadExcelTemplate,
  onError
}: RegistryWorkbenchProps): React.ReactElement {
  const text = registryText(locale)
  const [resource, setResource] = React.useState<RegistryResource>('categories')
  const [categoryCode, setCategoryCode] = React.useState<string>()
  const [version, setVersion] = React.useState<string>()
  const [compareVersion, setCompareVersion] = React.useState<string>()
  const [data, setData] = React.useState<RegistryData>(emptyRegistryData())
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [loading, setLoading] = React.useState(false)
  const [categoryDialog, setCategoryDialog] = React.useState(false)
  const [attributeItem, setAttributeItem] = React.useState<RegistryObject | null>(null)
  const [deleteAttributeItem, setDeleteAttributeItem] = React.useState<RegistryObject | null>(null)
  const [mappingItem, setMappingItem] = React.useState<RegistryObject | null>(null)
  const [proposalMergeItem, setProposalMergeItem] = React.useState<RegistryObject | null>(null)
  const [publishDialog, setPublishDialog] = React.useState(false)
  const [discardDialog, setDiscardDialog] = React.useState(false)
  const [auditMode, setAuditMode] = React.useState(false)
  const requestRef = React.useRef({ resource, categoryCode, version, compareVersion, search, status })

  React.useEffect(() => {
    requestRef.current = { resource, categoryCode, version, compareVersion, search, status }
  }, [resource, categoryCode, version, compareVersion, search, status])

  const load = React.useCallback(
    async (overrides: Partial<RegistryQuery> = {}) => {
      if (!ready) return
      const current = requestRef.current
      setLoading(true)
      try {
        const next = await requestData({
          page: overrides.page ?? 1,
          pageSize: overrides.pageSize ?? 25,
          resource: overrides.resource ?? current.resource,
          categoryCode: overrides.categoryCode ?? current.categoryCode,
          version: overrides.version ?? current.version,
          compareVersion: overrides.compareVersion ?? current.compareVersion,
          search: overrides.search ?? current.search,
          status: (overrides.status ?? current.status) === 'all' ? undefined : (overrides.status ?? current.status),
          target: overrides.target
        })
        setData(next)
      } catch (error) {
        onError(error instanceof Error ? error.message : 'Material profile request failed')
      } finally {
        setLoading(false)
      }
    },
    [onError, ready, requestData]
  )

  React.useEffect(() => {
    void load()
  }, [ready, resource, categoryCode, version, compareVersion, refreshToken])

  const mutate = React.useCallback(
    async (
      actionKey: string,
      input: RegistryObject,
      targetId?: string,
      next?: Partial<RegistryQuery>,
      rethrow = false
    ): Promise<RegistryObject | undefined> => {
      setLoading(true)
      try {
        const result = await executeAction(actionKey, input, targetId)
        await load(next)
        return result
      } catch (error) {
        onError(error instanceof Error ? error.message : 'Material profile action failed')
        if (rethrow) throw error
        return undefined
      } finally {
        setLoading(false)
      }
    },
    [executeAction, load, onError]
  )

  const openCategory = React.useCallback((item: RegistryObject) => {
    const code = readString(item['code'])
    if (!code) return
    setCategoryCode(code)
    setVersion(readString(item['draftVersion']) ?? readString(item['activeVersion']))
    setResource('overview')
    setSearch('')
    setStatus('all')
  }, [])

  const selectResource = React.useCallback((next: string) => {
    if (!isDetailResource(next)) return
    setResource(next)
    setSearch('')
    setStatus('all')
    if (next !== 'versions') setCompareVersion(undefined)
  }, [])

  const createDraft = React.useCallback(
    async (openNewAttribute = false): Promise<void> => {
      if (!categoryCode) return
      setLoading(true)
      try {
        const draft = await executeAction('create_drawing_registry_draft', { categoryCode })
        const nextVersion = readString(draft['version'])
        if (nextVersion) {
          setVersion(nextVersion)
          requestRef.current = { ...requestRef.current, version: nextVersion }
        }
        await load({ resource: openNewAttribute ? 'attributes' : resource, version: nextVersion })
        if (openNewAttribute) {
          setResource('attributes')
          setAttributeItem({})
        }
      } catch (error) {
        onError(error instanceof Error ? error.message : 'Material profile draft creation failed')
      } finally {
        setLoading(false)
      }
    },
    [categoryCode, executeAction, load, onError, resource]
  )

  if (resource === 'categories' || !categoryCode) {
    return (
      <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden" aria-label={text.materialProfiles}>
        <div className="shrink-0 rounded-lg border border-border bg-card px-3 py-2.5">
          <h2 className="text-lg font-semibold tracking-tight">{text.materialProfilesTitle}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        <RegistryStats meta={data.registry} loading={loading} text={text} />
        <Card className="gap-0 py-0 shadow-none">
          <CardContent className="flex flex-wrap items-center gap-2 p-2.5">
            <Input
              className="min-w-[220px] flex-1"
              value={search}
              placeholder={text.searchCategoryCodeOrName}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void load({ search: event.currentTarget.value })}
            />
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value)
                void load({ status: value })
              }}
            >
              <SelectTrigger className="w-[140px]" aria-label={text.categoryStatus}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{text.allStatuses}</SelectItem>
                <SelectItem value="active">{text.active}</SelectItem>
                <SelectItem value="inactive">{text.inactive}</SelectItem>
              </SelectContent>
            </Select>
            {data.registry.canManageRegistry !== false && (
              <>
                <RegistryExcelImport
                  locale={locale}
                  disabled={loading}
                  onDownloadTemplate={downloadExcelTemplate}
                  onPreview={executeFileAction}
                  onApply={(previewId, changeSummary) =>
                    executeAction('apply_drawing_registry_excel_import', { previewId, changeSummary })}
                  onApplied={() => load({ resource: 'categories' })}
                  onError={onError}
                />
                <Button size="sm" onClick={() => setCategoryDialog(true)}>
                  {text.newCategory}
                </Button>
              </>
            )}
            <Badge variant="outline" className="ml-auto tabular-nums">
              {data.total}
            </Badge>
          </CardContent>
        </Card>
        <RegistryTableCard
          fillAvailableHeight
          loading={loading}
          empty={data.items.length === 0}
          emptyText={text.noCategories}
        >
          <Table variant="sm" className="min-w-[1180px]">
            <TableHeader>
              <TableRow className="bg-muted/60">
                {[
                  text.category,
                  text.purpose,
                  text.activeVersion,
                  text.attributes,
                  text.draft,
                  text.ontology,
                  text.sync,
                  text.status,
                  ''
                ].map((label) => (
                  <TableHead key={label || 'actions'}>{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item, index) => {
                const code = readString(item['code']) ?? String(index)
                return (
                  <TableRow
                    key={code}
                    className="cursor-pointer"
                    tabIndex={0}
                    onClick={() => openCategory(item)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') openCategory(item)
                    }}
                  >
                    <TableCell>
                      <div className="font-medium">{readString(item['name']) ?? '—'}</div>
                      <div className="mt-0.5 font-mono text-xs text-muted-foreground">{code}</div>
                    </TableCell>
                    <TableCell>
                      <RegistryCategoryPurposeBadge value={readString(item['purpose'])} text={text} />
                    </TableCell>
                    <TableCell>
                      <VersionBadge value={readString(item['activeVersion'])} status="active" />
                    </TableCell>
                    <TableCell>
                      {readNumber(item['attributeCount'])} / {readNumber(item['requiredAttributeCount'])}{' '}
                      {text.required}
                    </TableCell>
                    <TableCell>
                      {item['draftVersion'] ? (
                        <div>
                          <VersionBadge value={readString(item['draftVersion'])} status="draft" />
                          <div className="mt-1 text-xs text-muted-foreground">
                            {readNumber(item['draftChangeCount'])} {text.changes}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate">
                      {readString(item['ontologyResourceId']) ?? (text.notBound)}
                    </TableCell>
                    <TableCell>
                      <div>{formatDate(item['ontologySyncedAt'], locale)}</div>
                      {readNumber(item['syncWarningCount']) > 0 && (
                        <Badge
                          variant="outline"
                          className="xui-status-warning mt-1"
                        >
                          {readNumber(item['syncWarningCount'])} {text.warnings}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={readString(item['status'])} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={(event) => {
                          event.stopPropagation()
                          openCategory(item)
                        }}
                      >
                        {text.open}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </RegistryTableCard>
        <Pager data={data} load={load} text={text} />
        <CategoryDialog
          open={categoryDialog}
          onOpenChange={setCategoryDialog}
          text={text}
          onSubmit={async (input) => {
            await mutate('create_drawing_registry_category', input, undefined, { resource: 'categories' })
          }}
        />
      </section>
    )
  }

  const activeVersion = readString(data.registry['activeVersion'])
  const draftVersion = readString(data.registry['draftVersion'])
  const revision = readNumber(data.registry['revision'])
  const canManage = data.registry.canManageRegistry !== false

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-hidden" aria-label={text.materialProfileDetail}>
      <div className="flex shrink-0 flex-col gap-3 rounded-lg border border-border bg-card px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex min-w-0 items-start gap-2">
            <TooltipProvider delayDuration={250}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="mt-0.5 shrink-0"
                    aria-label={text.materialProfiles}
                    onClick={() => {
                      setResource('categories')
                      setCategoryCode(undefined)
                      setVersion(undefined)
                    }}
                  >
                    <Icon icon={ArrowLeft02Icon} aria-hidden="true" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{text.materialProfiles}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight">{text.materialProfilesTitle}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold">{readString(data.items[0]?.['name']) ?? categoryCode}</span>
                {activeVersion && <VersionBadge value={activeVersion} status="active" />}
                {draftVersion && <VersionBadge value={draftVersion} status="draft" />}
              </div>
            </div>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {!draftVersion && (
              <Button size="sm" onClick={() => void createDraft()} disabled={loading}>
                {text.createDraft}
              </Button>
            )}
            {draftVersion && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void mutate('validate_drawing_registry_draft', { categoryCode, version: draftVersion })}
              >
                {text.validateDraft}
              </Button>
            )}
            {draftVersion && (
              <Button size="sm" onClick={() => setPublishDialog(true)}>
                {text.publishActivate}
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="grid min-h-0 min-w-0 flex-1 gap-3 overflow-hidden lg:grid-cols-[184px_minmax(0,1fr)]">
        <aside className="min-h-0 overflow-auto rounded-lg border border-border bg-card p-2">
          <div className="px-2 pt-1 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {text.categoryResources}
          </div>
          <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label={text.categoryResourceNavigation}>
            {RESOURCES.map((item) => {
              const active = (resource === 'version_diff' ? 'versions' : resource) === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-w-fit items-center rounded-md px-2.5 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring lg:w-full',
                    active
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                  onClick={() => selectResource(item.value)}
                >
                  <span className={cn('mr-2 size-1.5 rounded-full', active ? 'bg-primary' : 'bg-border')} />
                  {text[item.label]}
                </button>
              )
            })}
          </nav>
          <div className="mt-3 hidden border-t border-border px-2 pt-3 text-xs lg:block">
            <div className="flex justify-between gap-2 py-1 text-muted-foreground"><span>{text.activeVersionShort}</span><span className="font-mono text-foreground">{activeVersion ?? '—'}</span></div>
            <div className="flex justify-between gap-2 py-1 text-muted-foreground"><span>{text.draftVersionShort}</span><span className="font-mono text-foreground">{draftVersion ?? '—'}</span></div>
            <div className="flex justify-between gap-2 py-1 text-muted-foreground"><span>{text.revision}</span><span className="font-mono text-foreground">{revision}</span></div>
          </div>
        </aside>

        <div className="min-h-0 min-w-0 space-y-3 overflow-auto pr-1">

      {(resource === 'attributes' || resource === 'rules' || resource === 'proposals') && (
        <Card className="gap-0 py-0 shadow-none">
          <CardContent className="flex flex-wrap items-center gap-2 p-2.5">
            <Input
              className="min-w-[220px] flex-1"
              value={search}
              placeholder={resource === 'proposals' ? (text.searchProposals) : text.searchAttributes}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => event.key === 'Enter' && void load({ search: event.currentTarget.value })}
            />
            {resource === 'attributes' && canManage && (
              <Button
                size="sm"
                disabled={loading}
                onClick={() => (draftVersion ? setAttributeItem({}) : void createDraft(true))}
              >
                {text.newAttribute}
              </Button>
            )}
            <Badge variant="outline" className="ml-auto">
              {data.total}
            </Badge>
          </CardContent>
        </Card>
      )}

      {resource === 'overview' && <OverviewPanel item={data.items[0]} meta={data.registry} text={text} locale={locale} />}
      {resource === 'attributes' && (
        <AttributesPanel
          data={data}
          loading={loading}
          text={text}
          editable={Boolean(draftVersion && canManage)}
          onEdit={setAttributeItem}
          onDeprecate={(item) =>
            void mutate(
              'deprecate_drawing_registry_attribute',
              { categoryCode, version: draftVersion, expectedRevision: revision, attributeId: item['id'] },
              readString(item['id'])
            )
          }
          onDelete={setDeleteAttributeItem}
        />
      )}
      {resource === 'rules' && <RulesPanel data={data} loading={loading} text={text} />}
      {(resource === 'versions' || resource === 'version_diff') && (
        <VersionsPanel
          data={data}
          loading={loading}
          text={text}
          locale={locale}
          activeVersion={activeVersion}
          compareVersion={compareVersion}
          onCompareVersion={setCompareVersion}
          onCompare={(left, right) => {
            setVersion(left)
            setCompareVersion(right)
            setResource('version_diff')
          }}
          onBack={() => setResource('versions')}
          onActivate={(item) =>
            void mutate(
              'activate_drawing_registry_version',
              { categoryCode, version: item['version'] },
              readString(item['id'])
            )
          }
          canManage={canManage && !draftVersion}
          isDiff={resource === 'version_diff'}
        />
      )}
      {resource === 'mappings' && (
        <MappingsPanel
          data={data}
          loading={loading}
          text={text}
          canManage={canManage}
          onEdit={setMappingItem}
          onValidate={(item) =>
            void mutate('validate_drawing_output_mapping', { mappingId: item['id'] }, readString(item['id']))
          }
          onActivate={(item) =>
            void mutate(
              'activate_drawing_output_mapping',
              { mappingId: item['id'], expectedRevision: item['revision'] },
              readString(item['id'])
            )
          }
        />
      )}
      {(resource === 'sync_runs' || resource === 'audit') && (
        <SyncAuditPanel
          data={data}
          loading={loading}
          text={text}
          locale={locale}
          auditMode={auditMode || resource === 'audit'}
          onMode={(audit) => {
            setAuditMode(audit)
            setResource(audit ? 'audit' : 'sync_runs')
          }}
          canManage={canManage}
          onApply={(item) =>
            void mutate('apply_drawing_registry_sync', { syncRunId: item['id'] }, readString(item['id']))
          }
        />
      )}
      {resource === 'proposals' && (
        <ProposalsPanel
          data={data}
          loading={loading}
          text={text}
          locale={locale}
          canManage={canManage}
          onApprove={(item) =>
            void mutate(
              'review_drawing_attribute_proposal',
              { proposalId: item['id'], decision: 'approved' },
              readString(item['id']),
              { resource: 'proposals' }
            )
          }
          onReject={(item) =>
            void mutate(
              'review_drawing_attribute_proposal',
              { proposalId: item['id'], decision: 'rejected' },
              readString(item['id']),
              { resource: 'proposals' }
            )
          }
          onMerge={setProposalMergeItem}
        />
      )}

          {!['overview', 'version_diff'].includes(resource) && <Pager data={data} load={load} text={text} />}
        </div>
      </div>

      <AttributeSheet
        open={attributeItem !== null}
        onOpenChange={(open) => !open && setAttributeItem(null)}
        item={attributeItem ?? {}}
        text={text}
        version={draftVersion}
        categoryCode={categoryCode}
        revision={revision}
        onSubmit={async (input) => {
          await mutate('upsert_drawing_registry_attribute', input, readString(attributeItem?.['id']), {
            resource: 'attributes',
            version: draftVersion
          })
          setAttributeItem(null)
        }}
      />
      <MappingSheet
        open={mappingItem !== null}
        onOpenChange={(open) => !open && setMappingItem(null)}
        item={mappingItem ?? {}}
        categoryCode={categoryCode}
        text={text}
        onSubmit={async (input) => {
          await mutate('save_drawing_output_mapping_draft', input, readString(mappingItem?.['id']), {
            resource: 'mappings'
          })
          setMappingItem(null)
        }}
      />
      <ProposalMergeDialog
        open={proposalMergeItem !== null}
        onOpenChange={(open) => !open && setProposalMergeItem(null)}
        item={proposalMergeItem ?? {}}
        text={text}
        onSubmit={async (input) => {
          await mutate('merge_drawing_attribute_proposal', input, readString(proposalMergeItem?.['id']), {
            resource: 'proposals'
          })
          setProposalMergeItem(null)
        }}
      />
      <PublishDialog
        open={publishDialog}
        onOpenChange={setPublishDialog}
        text={text}
        onSubmit={async (changeSummary) => {
          await mutate(
            'publish_drawing_registry_version',
            { categoryCode, version: draftVersion, expectedRevision: revision, changeSummary },
            undefined,
            { resource: 'overview', version: draftVersion },
            true
          )
          setPublishDialog(false)
        }}
      />
      <ConfirmationDialog
        open={discardDialog}
        title={text.discardCurrentDraft}
        description={text.discardDraftDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.discard}
        pendingLabel={text.discarding}
        tone="destructive"
        onOpenChange={setDiscardDialog}
        onConfirm={async () => {
          await mutate(
            'discard_drawing_registry_draft',
            { categoryCode, version: draftVersion, expectedRevision: revision },
            undefined,
            { resource: 'overview' },
            true
          )
        }}
      />
      <ConfirmationDialog
        open={deleteAttributeItem !== null}
        title={text.deleteMaterialProfileAttribute}
        description={text.deleteAttributeDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.deleteAttribute}
        pendingLabel={text.deleting}
        tone="destructive"
        confirmDisabled={!deleteAttributeItem}
        onOpenChange={(open) => {
          if (!open) setDeleteAttributeItem(null)
        }}
        onConfirm={async () => {
          if (!deleteAttributeItem) return
          await mutate(
            'delete_drawing_registry_attribute',
            { categoryCode, version: draftVersion, expectedRevision: revision, attributeId: deleteAttributeItem['id'] },
            readString(deleteAttributeItem['id']),
            undefined,
            true
          )
          setDeleteAttributeItem(null)
        }}
      >
        <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
          <div className="font-medium">{readString(deleteAttributeItem?.['label']) ?? readString(deleteAttributeItem?.['code']) ?? '—'}</div>
          <div className="mt-0.5 font-mono text-xs text-muted-foreground">{readString(deleteAttributeItem?.['code']) ?? '—'}</div>
        </div>
      </ConfirmationDialog>
      {draftVersion && canManage && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDiscardDialog(true)}>
            {text.discardDraft}
          </Button>
        </div>
      )}
    </section>
  )
}

function RegistryStats({ meta, loading, text }: { meta: RegistryMeta; loading: boolean; text: RegistryText }) {
  const stats = [
    [text.categories, meta.categoryCount],
    [text.activeCategories, meta.activeCategoryCount],
    [text.drafts, meta.draftCount],
    [text.proposals, meta.pendingProposalCount],
    [text.syncWarnings, meta.syncWarningCount],
    [text.syncFailures, meta.recentSyncFailureCount]
  ]
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      {stats.map(([label, value]) => (
        <Card key={String(label)} className="gap-1 p-3 shadow-none">
          <div className="text-xs text-muted-foreground">{label}</div>
          {loading ? (
            <Skeleton className="h-6 w-12" />
          ) : (
            <div className="text-xl font-semibold tabular-nums">{typeof value === 'number' ? value : 0}</div>
          )}
        </Card>
      ))}
    </div>
  )
}

function OverviewPanel({
  item,
  meta,
  text,
  locale
}: {
  item?: RegistryObject
  meta: RegistryMeta
  text: RegistryText
  locale: string
}) {
  if (!item) return <EmptyState text={text.categoryInformationUnavailable} />
  const hints = readStringArray(item['classificationHints'])
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Card className="shadow-none lg:col-span-2">
        <CardHeader>
          <CardTitle>{text.categoryProfile}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Info label={text.name} value={readString(item['name'])} />
          <Info label={text.code} value={readString(item['code'])} mono />
          <Info label={text.purpose} value={registryCategoryPurposeLabel(readString(item['purpose']), text)} />
          <Info label={text.status} value={readString(item['status'])} />
          <Info label={text.activeVersion} value={readString(meta['activeVersion'])} />
          <Info label={text.description} value={readString(item['description'])} wide />
          <div className="sm:col-span-2">
            <div className="mb-1 text-xs text-muted-foreground">{text.classificationHints}</div>
            <div className="flex flex-wrap gap-1">
              {hints.length
                ? hints.map((hint) => (
                    <Badge variant="secondary" key={hint}>
                      {hint}
                    </Badge>
                  ))
                : '—'}
            </div>
          </div>
        </CardContent>
      </Card>
      <Card className="shadow-none">
        <CardHeader>
          <CardTitle>{text.ontologySync}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Info label="Resource" value={readString(item['ontologyResourceId'])} mono />
          <Info label="Snapshot" value={readString(item['ontologySnapshotId'])} mono />
          <Info label="Graph version" value={readString(item['ontologyGraphVersion'])} mono />
          <Info label={text.syncedAt} value={formatDate(item['ontologySyncedAt'], locale)} />
        </CardContent>
      </Card>
    </div>
  )
}

function AttributesPanel({
  data,
  loading,
  text,
  editable,
  onEdit,
  onDeprecate,
  onDelete
}: {
  data: RegistryData
  loading: boolean
  text: RegistryText
  editable: boolean
  onEdit: (item: RegistryObject) => void
  onDeprecate: (item: RegistryObject) => void
  onDelete: (item: RegistryObject) => void
}) {
  return (
    <RegistryTableCard
      loading={loading}
      empty={!data.items.length}
      emptyText={text.noAttributeDefinitions}
    >
      <Table variant="sm" className="min-w-[1480px]">
        <TableHeader>
          <TableRow className="bg-muted/60">
            {[
              text.codeName,
              text.preciseLocation,
              text.imageLookupMethod,
              text.type,
              text.scope,
              text.unit
            ].map((value) => (
              <TableHead key={value}>{value}</TableHead>
            ))}
            <TableHead className="w-16 text-center">{text.requiredLabel}</TableHead>
            {[
              text.origin,
              text.status,
              ''
            ].map((value) => (
              <TableHead key={value || 'actions'}>{value}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((item, index) => (
            <TableRow key={readString(item['id']) ?? String(index)}>
              <TableCell>
                <div className="font-mono text-xs">{readString(item['code'])}</div>
                <div className="mt-1 font-medium">{readString(item['label'])}</div>
              </TableCell>
              <GuidanceCell value={readString(item['preciseLocation'])} />
              <GuidanceCell value={readString(item['imageLookupMethod'])} />
              <TableCell>
                <Badge variant="outline">{readString(item['valueType'])}</Badge>
              </TableCell>
              <TableCell>
                {readString(item['cardinality']) === 'repeatable'
                  ? `${text.component} · ${readString(item['componentType']) ?? '—'}[*]`
                  : text.materialSubjectRoot}
              </TableCell>
              <TableCell>{readString(item['defaultUnit']) ?? '—'}</TableCell>
              <TableCell className="text-center">
                <RequiredStateIcon required={item['required'] === true} text={text} />
              </TableCell>
              <TableCell>{readString(item['origin'])}</TableCell>
              <TableCell>
                <StatusBadge value={item['active'] === false ? 'deprecated' : 'active'} />
              </TableCell>
              <TableCell className="text-right">
                {editable && (
                  <div className="flex justify-end gap-1">
                    <Button variant="outline" size="xs" onClick={() => onEdit(item)}>
                      {text.edit}
                    </Button>
                    {item['active'] !== false && (
                      <Button variant="ghost" size="xs" className="text-destructive" onClick={() => onDeprecate(item)}>
                        {text.deprecate}
                      </Button>
                    )}
                    <Button variant="ghost" size="xs" className="text-destructive" onClick={() => onDelete(item)}>
                      {text.delete}
                    </Button>
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </RegistryTableCard>
  )
}

function RequiredStateIcon({ required, text }: { required: boolean; text: RegistryText }) {
  const label = required ? text.yes : text.no
  return (
    <span
      className={cn(
        'inline-flex size-6 items-center justify-center rounded-md border',
        required
          ? 'border-primary/25 bg-primary/10 text-primary'
          : 'border-border bg-muted/45 text-muted-foreground'
      )}
      role="img"
      aria-label={label}
      title={label}
    >
      {required ? <Icon icon={Tick02Icon} className="size-3.5" aria-hidden="true" /> : <Icon icon={MinusSignIcon} className="size-3.5" aria-hidden="true" />}
    </span>
  )
}

function GuidanceCell({ value }: { value?: string }) {
  if (!value) return <TableCell>—</TableCell>
  return (
    <TableCell className="max-w-[260px]">
      <TooltipProvider delayDuration={250}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block truncate" tabIndex={0}>
              {value}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-sm whitespace-normal">
            {value}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </TableCell>
  )
}

function RulesPanel({ data, loading, text }: { data: RegistryData; loading: boolean; text: RegistryText }) {
  return (
    <RegistryTableCard
      loading={loading}
      empty={!data.items.length}
      emptyText={text.noRulesInThisVersion}
    >
      <Table variant="sm" className="min-w-[900px]">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead>{text.attribute}</TableHead>
            <TableHead>{text.ruleType}</TableHead>
            <TableHead>{text.structuredOperands}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((item, index) => (
            <TableRow key={readString(item['id']) ?? String(index)}>
              <TableCell className="font-mono text-xs">{readString(item['attributeCode'])}</TableCell>
              <TableCell>
                <Badge variant="outline">{readString(item['type'])}</Badge>
              </TableCell>
              <TableCell className="max-w-[600px] text-xs text-muted-foreground">
                {compactObject(item['rule'])}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </RegistryTableCard>
  )
}

function VersionsPanel({
  data,
  loading,
  text,
  locale,
  activeVersion,
  compareVersion,
  onCompareVersion,
  onCompare,
  onBack,
  onActivate,
  canManage,
  isDiff
}: {
  data: RegistryData
  loading: boolean
  text: RegistryText
  locale: string
  activeVersion?: string
  compareVersion?: string
  onCompareVersion: (value: string) => void
  onCompare: (left: string, right: string) => void
  onBack: () => void
  onActivate: (item: RegistryObject) => void
  canManage: boolean
  isDiff: boolean
}) {
  if (isDiff)
    return (
      <div className="space-y-3">
        <Button variant="outline" size="sm" onClick={onBack}>
          {text.backToVersions}
        </Button>
        <RegistryTableCard
          loading={loading}
          empty={!data.items.length}
          emptyText={text.noDifferences}
        >
          <Table variant="sm" className="min-w-[900px]">
            <TableHeader>
              <TableRow className="bg-muted/60">
                <TableHead>{text.attribute}</TableHead>
                <TableHead>{text.change}</TableHead>
                <TableHead>{text.fields}</TableHead>
                <TableHead>{text.before}</TableHead>
                <TableHead>{text.after}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item, index) => (
                <TableRow key={readString(item['id']) ?? String(index)}>
                  <TableCell className="font-mono text-xs">{readString(item['attributeCode'])}</TableCell>
                  <TableCell>
                    <StatusBadge value={readString(item['changeType'])} />
                  </TableCell>
                  <TableCell>{readStringArray(item['fields']).join(', ') || '—'}</TableCell>
                  <TableCell className="max-w-[280px] text-xs">{compactObject(item['before'])}</TableCell>
                  <TableCell className="max-w-[280px] text-xs">{compactObject(item['after'])}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </RegistryTableCard>
      </div>
    )
  const versions = data.items
    .map((item) => readString(item['version']))
    .filter((value): value is string => Boolean(value))
  return (
    <div className="space-y-3">
      <Card className="gap-0 py-0 shadow-none">
        <CardContent className="flex flex-wrap items-center gap-2 p-2.5">
          <span className="text-sm text-muted-foreground">{text.compareActiveVersion}</span>
          <Select value={compareVersion} onValueChange={onCompareVersion}>
            <SelectTrigger className="w-[160px]">
              <SelectValue placeholder={text.selectVersion} />
            </SelectTrigger>
            <SelectContent>
              {versions
                .filter((item) => item !== activeVersion)
                .map((item) => (
                  <SelectItem key={item} value={item}>
                    {item}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            disabled={!activeVersion || !compareVersion}
            onClick={() => activeVersion && compareVersion && onCompare(activeVersion, compareVersion)}
          >
            {text.viewDiff}
          </Button>
        </CardContent>
      </Card>
      <RegistryTableCard loading={loading} empty={!data.items.length} emptyText={text.noVersions}>
        <Table variant="sm" className="min-w-[900px]">
          <TableHeader>
            <TableRow className="bg-muted/60">
              <TableHead>{text.version}</TableHead>
              <TableHead>{text.status}</TableHead>
              <TableHead>{text.base}</TableHead>
              <TableHead>{text.bump}</TableHead>
              <TableHead>{text.summary}</TableHead>
              <TableHead>{text.publishedAt}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((item, index) => (
              <TableRow key={readString(item['id']) ?? String(index)}>
                <TableCell className="font-mono">{readString(item['version'])}</TableCell>
                <TableCell>
                  <StatusBadge value={readString(item['status'])} />
                </TableCell>
                <TableCell>{readString(item['baseVersion']) ?? '—'}</TableCell>
                <TableCell>{readString(item['requiredBump'])}</TableCell>
                <TableCell className="max-w-[300px]">{readString(item['changeSummary']) ?? '—'}</TableCell>
                <TableCell>{formatDate(item['publishedAt'], locale)}</TableCell>
                <TableCell className="text-right">
                  {canManage && item['status'] === 'archived' && (
                    <Button variant="outline" size="xs" onClick={() => onActivate(item)}>
                      {text.activate}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </RegistryTableCard>
    </div>
  )
}

function MappingsPanel({
  data,
  loading,
  text,
  canManage,
  onEdit,
  onValidate,
  onActivate
}: {
  data: RegistryData
  loading: boolean
  text: RegistryText
  canManage: boolean
  onEdit: (item: RegistryObject) => void
  onValidate: (item: RegistryObject) => void
  onActivate: (item: RegistryObject) => void
}) {
  return (
    <RegistryTableCard
      loading={loading}
      empty={!data.items.length}
      emptyText={text.noOutputMappings}
    >
      <Table variant="sm" className="min-w-[1000px]">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead>{text.name}</TableHead>
            <TableHead>{text.target}</TableHead>
            <TableHead>{text.version}</TableHead>
            <TableHead>{text.status}</TableHead>
            <TableHead>{text.templateRange}</TableHead>
            <TableHead>{text.columns}</TableHead>
            <TableHead>{text.contextFields}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((item, index) => (
            <TableRow key={readString(item['id']) ?? String(index)}>
              <TableCell className="font-medium">{readString(item['name'])}</TableCell>
              <TableCell>{readString(item['target'])}</TableCell>
              <TableCell className="font-mono">{readString(item['version'])}</TableCell>
              <TableCell>
                <StatusBadge value={readString(item['status'])} />
              </TableCell>
              <TableCell>{readString(item['templateRange']) ?? '—'}</TableCell>
              <TableCell>{Array.isArray(item['columns']) ? item['columns'].length : 0}</TableCell>
              <TableCell>{readStringArray(item['externalContextFields']).join(', ') || '—'}</TableCell>
              <TableCell className="text-right">
                {canManage && (
                  <div className="flex justify-end gap-1">
                    <Button variant="outline" size="xs" onClick={() => onEdit(item)}>
                      {text.editDraft}
                    </Button>
                    <Button variant="ghost" size="xs" onClick={() => onValidate(item)}>
                      {text.validate}
                    </Button>
                    {item['status'] === 'draft' && (
                      <Button size="xs" onClick={() => onActivate(item)}>
                        {text.activateMapping}
                      </Button>
                    )}
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </RegistryTableCard>
  )
}

function SyncAuditPanel({
  data,
  loading,
  text,
  locale,
  auditMode,
  onMode,
  canManage,
  onApply
}: {
  data: RegistryData
  loading: boolean
  text: RegistryText
  locale: string
  auditMode: boolean
  onMode: (audit: boolean) => void
  canManage: boolean
  onApply: (item: RegistryObject) => void
}) {
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button size="sm" variant={auditMode ? 'outline' : 'secondary'} onClick={() => onMode(false)}>
          {text.syncRuns}
        </Button>
        <Button size="sm" variant={auditMode ? 'secondary' : 'outline'} onClick={() => onMode(true)}>
          {text.auditEvents}
        </Button>
      </div>
      <RegistryTableCard
        loading={loading}
        empty={!data.items.length}
        emptyText={auditMode ? (text.noAuditEvents) : text.noSyncRuns}
      >
        <Table variant="sm" className="min-w-[980px]">
          <TableHeader>
            <TableRow className="bg-muted/60">
              {(auditMode
                ? [
                    text.action,
                    text.version,
                    text.subject,
                    text.details,
                    text.time,
                    ''
                  ]
                : [
                    text.status,
                    'Resource',
                    'Snapshot',
                    text.differences,
                    text.warningCountLabel,
                    text.time,
                    ''
                  ]
              ).map((value) => (
                <TableHead key={value || 'action'}>{value}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((item, index) =>
              auditMode ? (
                <TableRow key={readString(item['id']) ?? String(index)}>
                  <TableCell className="font-medium">{readString(item['action'])}</TableCell>
                  <TableCell>{readString(item['version']) ?? '—'}</TableCell>
                  <TableCell>{readString(item['subjectType'])}</TableCell>
                  <TableCell className="max-w-[360px] text-xs">{compactObject(item['details'])}</TableCell>
                  <TableCell>{formatDate(item['createdAt'], locale)}</TableCell>
                  <TableCell />
                </TableRow>
              ) : (
                <TableRow key={readString(item['id']) ?? String(index)}>
                  <TableCell>
                    <StatusBadge value={readString(item['status'])} />
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate font-mono text-xs">
                    {readString(item['resourceId'])}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{readString(item['snapshotId']) ?? '—'}</TableCell>
                  <TableCell>{compactObject(item['summary'])}</TableCell>
                  <TableCell>{readStringArray(item['warnings']).length}</TableCell>
                  <TableCell>{formatDate(item['createdAt'], locale)}</TableCell>
                  <TableCell className="text-right">
                    {canManage && item['status'] === 'previewed' && (
                      <Button size="xs" onClick={() => onApply(item)}>
                        {text.apply}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            )}
          </TableBody>
        </Table>
      </RegistryTableCard>
    </div>
  )
}

function ProposalsPanel({
  data,
  loading,
  text,
  locale,
  canManage,
  onApprove,
  onReject,
  onMerge
}: {
  data: RegistryData
  loading: boolean
  text: RegistryText
  locale: string
  canManage: boolean
  onApprove: (item: RegistryObject) => void
  onReject: (item: RegistryObject) => void
  onMerge: (item: RegistryObject) => void
}) {
  return (
    <RegistryTableCard
      loading={loading}
      empty={!data.items.length}
      emptyText={text.noAttributeProposals}
    >
      <Table variant="sm" className="min-w-[1080px]">
        <TableHeader>
          <TableRow className="bg-muted/60">
            <TableHead>{text.candidate}</TableHead>
            <TableHead>{text.source}</TableHead>
            <TableHead>{text.sampleValue}</TableHead>
            <TableHead>{text.linkedAttribute}</TableHead>
            <TableHead>{text.status}</TableHead>
            <TableHead>{text.updated}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.items.map((item, index) => (
            <TableRow key={readString(item['id']) ?? String(index)}>
              <TableCell>
                <div className="font-mono text-xs">{readString(item['candidateCode'])}</div>
                <div className="mt-1 font-medium">{readString(item['candidateLabel'])}</div>
              </TableCell>
              <TableCell>{readString(item['source'])}</TableCell>
              <TableCell className="max-w-[240px]">{readString(item['sampleRawValue']) ?? '—'}</TableCell>
              <TableCell className="font-mono text-xs">{readString(item['linkedAttributeCode']) ?? '—'}</TableCell>
              <TableCell>
                <StatusBadge value={readString(item['status'])} />
              </TableCell>
              <TableCell>{formatDate(item['updatedAt'], locale)}</TableCell>
              <TableCell className="text-right">
                {canManage && readString(item['status']) === 'draft' && (
                  <div className="flex justify-end gap-1">
                    <Button variant="outline" size="xs" onClick={() => onApprove(item)}>
                      {text.approve}
                    </Button>
                    <Button variant="outline" size="xs" onClick={() => onMerge(item)}>
                      {text.merge}
                    </Button>
                    <Button variant="ghost" size="xs" className="text-destructive" onClick={() => onReject(item)}>
                      {text.reject}
                    </Button>
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </RegistryTableCard>
  )
}

function AttributeSheet({
  open,
  onOpenChange,
  item,
  text,
  version,
  categoryCode,
  revision,
  onSubmit
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: RegistryObject
  text: RegistryText
  version?: string
  categoryCode: string
  revision: number
  onSubmit: (input: RegistryObject) => Promise<void>
}) {
  const [form, setForm] = React.useState<AttributeForm>(() => attributeFormFromItem(item))
  React.useEffect(() => setForm(attributeFormFromItem(item)), [item])
  const update = <Key extends keyof AttributeForm>(key: Key, value: AttributeForm[Key]) =>
    setForm((current) => ({ ...current, [key]: value }))
  const submit = () =>
    void onSubmit({
      categoryCode,
      version,
      expectedRevision: revision,
      attributeId: readString(item['id']),
      code: form.code,
      name: form.label,
      description: form.description,
      preciseLocation: form.preciseLocation,
      imageLookupMethod: form.imageLookupMethod,
      valueType: form.valueType,
      cardinality: form.cardinality,
      componentType: form.cardinality === 'repeatable' ? form.componentType : undefined,
      defaultUnit: form.defaultUnit,
      allowedUnits: splitList(form.allowedUnits),
      required: form.required,
      active: form.active,
      aliases: splitList(form.aliases),
      enumValues:
        form.valueType === 'enum'
          ? form.enums.map((entry) => ({ code: entry.code, labels: splitList(entry.labels) }))
          : undefined,
      rules: form.rules.map(ruleDraftToObject),
      ontologyPropertyCode: form.ontologyPropertyCode
    })
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>
            {item['id'] ? (text.editAttribute) : text.newAttribute}
          </SheetTitle>
          <SheetDescription>
            {text.onlyDraftVersionsAreEditableActiveVersionsRemainImmutable}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1 px-4">
          <div className="space-y-5 pb-6">
            <FormGrid>
              <Field label={text.attributeCode}>
                <Input
                  value={form.code}
                  onChange={(event) => update('code', event.target.value)}
                  placeholder="wire.total_length"
                />
              </Field>
              <Field label={text.name}>
                <Input value={form.label} onChange={(event) => update('label', event.target.value)} />
              </Field>
              <Field label={text.valueType}>
                <Select value={form.valueType} onValueChange={(value) => update('valueType', value)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VALUE_TYPES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={text.propertySubject}>
                <Select
                  value={form.cardinality}
                  onValueChange={(value) => update('cardinality', value === 'repeatable' ? 'repeatable' : 'single')}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">{text.materialSubjectRootOption}</SelectItem>
                    <SelectItem value="repeatable">{text.componentSubjectRepeatable}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              {form.cardinality === 'repeatable' && (
                <Field label={text.componentType}>
                  <Input
                    value={form.componentType}
                    onChange={(event) => update('componentType', event.target.value)}
                    placeholder="connector"
                  />
                </Field>
              )}
              <Field label={text.defaultUnit}>
                <Input
                  value={form.defaultUnit}
                  onChange={(event) => update('defaultUnit', event.target.value)}
                  disabled={!['dimension', 'tolerance'].includes(form.valueType)}
                />
              </Field>
              <Field label={text.allowedUnitsCommaSeparated} wide>
                <Input
                  value={form.allowedUnits}
                  onChange={(event) => update('allowedUnits', event.target.value)}
                  disabled={!['dimension', 'tolerance'].includes(form.valueType)}
                />
              </Field>
              <Field label={text.aliasesCommaSeparated} wide>
                <Input value={form.aliases} onChange={(event) => update('aliases', event.target.value)} />
              </Field>
              <Field label={text.descriptionField} wide>
                <Textarea value={form.description} onChange={(event) => update('description', event.target.value)} />
              </Field>
              <Field label={text.preciseLocation} wide>
                <Textarea
                  value={form.preciseLocation}
                  onChange={(event) => update('preciseLocation', event.target.value)}
                  placeholder={
                    text.preciseLocationExample
                  }
                />
              </Field>
              <Field label={text.imageLookupMethod} wide>
                <Textarea
                  value={form.imageLookupMethod}
                  onChange={(event) => update('imageLookupMethod', event.target.value)}
                  placeholder={
                    text.imageLookupMethodHint
                  }
                />
              </Field>
              <Field label={text.ontologyPropertyCode} wide>
                <Input
                  value={form.ontologyPropertyCode}
                  onChange={(event) => update('ontologyPropertyCode', event.target.value)}
                />
              </Field>
            </FormGrid>
            <div className="flex flex-wrap gap-6">
              <ToggleField
                label={text.requiredAttribute}
                checked={form.required}
                onCheckedChange={(checked) => update('required', checked)}
              />
              <ToggleField
                label={text.activeAttribute}
                checked={form.active}
                onCheckedChange={(checked) => update('active', checked)}
              />
            </div>
            {form.valueType === 'enum' && (
              <EnumEditor entries={form.enums} text={text} onChange={(entries) => update('enums', entries)} />
            )}
            <RuleEditor rules={form.rules} text={text} onChange={(rules) => update('rules', rules)} />
          </div>
        </ScrollArea>
        <SheetFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {text.cancel}
          </Button>
          <Button onClick={submit} disabled={!version || !form.code.trim() || !form.label.trim()}>
            {text.saveAttribute}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function ProposalMergeDialog({
  open,
  onOpenChange,
  item,
  text,
  onSubmit
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: RegistryObject
  text: RegistryText
  onSubmit: (input: RegistryObject) => Promise<void>
}) {
  const [attributeCode, setAttributeCode] = React.useState('')
  const [comment, setComment] = React.useState('')
  React.useEffect(() => {
    setAttributeCode('')
    setComment('')
  }, [item])
  const submit = async () => {
    await onSubmit({
      proposalId: item['id'],
      attributeCode,
      comment
    })
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{text.mergeAttributeProposal}</DialogTitle>
          <DialogDescription>
            {text.mergeProposalDescription}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Info label={text.candidateCode} value={readString(item['candidateCode'])} mono />
          <Field label={text.existingAttributeCode}>
            <Input
              value={attributeCode}
              onChange={(event) => setAttributeCode(event.target.value)}
              placeholder="wire.total_length"
            />
          </Field>
          <Field label={text.comment}>
            <Textarea value={comment} onChange={(event) => setComment(event.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {text.cancel}
          </Button>
          <Button disabled={!attributeCode.trim()} onClick={() => void submit()}>
            {text.confirmMerge}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MappingSheet({
  open,
  onOpenChange,
  item,
  categoryCode,
  text,
  onSubmit
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: RegistryObject
  categoryCode: string
  text: RegistryText
  onSubmit: (input: RegistryObject) => Promise<void>
}) {
  const [name, setName] = React.useState('')
  const [version, setVersion] = React.useState('1.0.1')
  const [target, setTarget] = React.useState('excel')
  const [templateRange, setTemplateRange] = React.useState('')
  const [contextFields, setContextFields] = React.useState('')
  const [limits, setLimits] = React.useState('')
  const [columns, setColumns] = React.useState<MappingColumnDraft[]>([])
  React.useEffect(() => {
    setName(readString(item['name']) ?? '')
    const currentVersion = readString(item['version']) ?? '1.0.0'
    setVersion(readString(item['status']) === 'active' ? nextPatchVersion(currentVersion) : currentVersion)
    setTarget(readString(item['target']) ?? 'excel')
    setTemplateRange(readString(item['templateRange']) ?? '')
    setContextFields(readStringArray(item['externalContextFields']).join(', '))
    setLimits(objectNumberPairs(item['componentExpansionLimits']))
    setColumns(readObjectArray(item['columns']).map(mappingColumnFromItem))
  }, [item])
  const submit = () =>
    void onSubmit({
      categoryCode,
      expectedRevision: readNumber(item['revision']) || undefined,
      name,
      version,
      target,
      templateRange,
      externalContextFields: splitList(contextFields),
      componentExpansionLimits: parseNumberPairs(limits),
      columns: columns.map((column) => ({
        column: column.column,
        header: column.header,
        attributeCode: optional(column.attributeCode),
        componentPath: optional(column.componentPath),
        externalContextKey: optional(column.externalContextKey),
        formatter: optional(column.formatter)
      }))
    })
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-3xl">
        <SheetHeader>
          <SheetTitle>{text.outputMappingDraft}</SheetTitle>
          <SheetDescription>
            {text.businessTemplateContextHint}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1 px-4">
          <div className="space-y-4 pb-6">
            <FormGrid>
              <Field label={text.name}>
                <Input value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field label={text.mappingVersion}>
                <Input value={version} onChange={(event) => setVersion(event.target.value)} />
              </Field>
              <Field label={text.target}>
                <Select value={target} onValueChange={setTarget}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {['excel', 'material_master', 'erp', 'plm'].map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label={text.templateRange}>
                <Input
                  value={templateRange}
                  onChange={(event) => setTemplateRange(event.target.value)}
                  placeholder="A:R"
                />
              </Field>
              <Field label={text.externalContextFields} wide>
                <Input
                  value={contextFields}
                  onChange={(event) => setContextFields(event.target.value)}
                  placeholder="factory, owner, createdAt"
                />
              </Field>
              <Field label={text.componentExpansionLimits} wide>
                <Input
                  value={limits}
                  onChange={(event) => setLimits(event.target.value)}
                  placeholder="connector=6, terminal=6"
                />
              </Field>
            </FormGrid>
            <div className="flex items-center justify-between">
              <h3 className="font-medium">{text.columnMappings}</h3>
              <Button
                size="xs"
                variant="outline"
                onClick={() => setColumns((current) => [...current, emptyMappingColumn()])}
              >
                {text.addColumn}
              </Button>
            </div>
            <div className="space-y-2">
              {columns.map((column, index) => (
                <Card key={`${column.column}:${index}`} className="gap-2 p-3 shadow-none">
                  <div className="grid gap-2 sm:grid-cols-6">
                    <Input
                      aria-label={text.column}
                      value={column.column}
                      onChange={(event) => updateMappingColumn(setColumns, index, 'column', event.target.value)}
                      placeholder="A"
                    />
                    <Input
                      className="sm:col-span-2"
                      aria-label={text.header}
                      value={column.header}
                      onChange={(event) => updateMappingColumn(setColumns, index, 'header', event.target.value)}
                      placeholder={text.header}
                    />
                    <Input
                      aria-label={text.attributeCode}
                      value={column.attributeCode}
                      onChange={(event) => updateMappingColumn(setColumns, index, 'attributeCode', event.target.value)}
                      placeholder="material_no"
                    />
                    <Input
                      aria-label={text.componentPath}
                      value={column.componentPath}
                      onChange={(event) => updateMappingColumn(setColumns, index, 'componentPath', event.target.value)}
                      placeholder="connector[1]"
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      className="text-destructive"
                      onClick={() => setColumns((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    >
                      {text.remove}
                    </Button>
                    <Input
                      className="sm:col-span-2"
                      aria-label={text.contextField}
                      value={column.externalContextKey}
                      onChange={(event) =>
                        updateMappingColumn(setColumns, index, 'externalContextKey', event.target.value)
                      }
                      placeholder="factory"
                    />
                    <Select
                      value={column.formatter || 'plain'}
                      onValueChange={(value) => updateMappingColumn(setColumns, index, 'formatter', value)}
                    >
                      <SelectTrigger className="sm:col-span-2">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {['plain', 'boolean_cn', 'dimension', 'tolerance', 'joined_notes'].map((value) => (
                          <SelectItem key={value} value={value}>
                            {value}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </ScrollArea>
        <SheetFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {text.cancel}
          </Button>
          <Button onClick={submit} disabled={!name.trim() || !version.trim()}>
            {text.saveDraft}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

function CategoryDialog({
  open,
  onOpenChange,
  text,
  onSubmit
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  text: RegistryText
  onSubmit: (input: RegistryObject) => Promise<void>
}) {
  const [code, setCode] = React.useState('')
  const [name, setName] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [purpose, setPurpose] = React.useState<DrawingMaterialCategoryPurpose>(
    DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE
  )
  const [hints, setHints] = React.useState('')
  const [resourceId, setResourceId] = React.useState('')
  const submit = async () => {
    await onSubmit({
      code,
      name,
      description,
      purpose,
      classificationHints: splitList(hints),
      ontologyResourceId: optional(resourceId)
    })
    onOpenChange(false)
    setCode('')
    setName('')
    setDescription('')
    setPurpose(DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE)
    setHints('')
    setResourceId('')
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{text.createMaterialCategory}</DialogTitle>
          <DialogDescription>
            {text.createCategoryDescription}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label={text.categoryCode}>
            <Input value={code} onChange={(event) => setCode(event.target.value)} placeholder="motor_accessory" />
          </Field>
          <Field label={text.name}>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={text.purpose}>
            <Select
              value={purpose}
              onValueChange={(value) => {
                if (isDrawingMaterialCategoryPurpose(value)) setPurpose(value)
              }}
            >
              <SelectTrigger aria-label={text.purpose}>
                <SelectValue placeholder={text.selectPurpose} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="material_standardization">{text.materialStandardization}</SelectItem>
                <SelectItem value="quotation_support">{text.quotationSupport}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label={text.description}>
            <Textarea value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <Field label={text.classificationHintsCommaSeparated}>
            <Input value={hints} onChange={(event) => setHints(event.target.value)} />
          </Field>
          <Field label="Ontology resource ID">
            <Input value={resourceId} onChange={(event) => setResourceId(event.target.value)} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {text.cancel}
          </Button>
          <Button disabled={!/^[a-z][a-z0-9_]*$/.test(code) || !name.trim()} onClick={() => void submit()}>
            {text.createCategory}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function PublishDialog({
  open,
  onOpenChange,
  text,
  onSubmit
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  text: RegistryText
  onSubmit: (summary: string) => Promise<void>
}) {
  const [summary, setSummary] = React.useState('')
  React.useEffect(() => {
    if (!open) setSummary('')
  }, [open])

  return (
    <ConfirmationDialog
      open={open}
      title={text.publishAndActivateRegistryVersion}
      description={text.publishVersionDescription}
      cancelLabel={text.cancel}
      confirmLabel={text.publishActivate}
      pendingLabel={text.publishing}
      confirmDisabled={!summary.trim()}
      onOpenChange={onOpenChange}
      onConfirm={() => onSubmit(summary.trim())}
    >
      <Field label={text.changeSummary}>
        <Textarea value={summary} onChange={(event) => setSummary(event.target.value)} />
      </Field>
    </ConfirmationDialog>
  )
}

interface AttributeForm {
  code: string
  label: string
  description: string
  preciseLocation: string
  imageLookupMethod: string
  valueType: string
  cardinality: 'single' | 'repeatable'
  componentType: string
  defaultUnit: string
  allowedUnits: string
  required: boolean
  active: boolean
  aliases: string
  enums: EnumDraft[]
  rules: RuleDraft[]
  ontologyPropertyCode: string
}
interface EnumDraft {
  code: string
  labels: string
}
interface RuleDraft {
  type: string
  from: string
  to: string
  multiplier: string
  mapping: string
  left: string
  operator: string
  right: string
  message: string
  componentType: string
  expectedAttribute: string
  sources: string
  target: string
  tolerance: string
  operation: string
  unit: string
}
interface MappingColumnDraft {
  column: string
  header: string
  attributeCode: string
  componentPath: string
  externalContextKey: string
  formatter: string
}

function attributeFormFromItem(item: RegistryObject): AttributeForm {
  return {
    code: readString(item['code']) ?? '',
    label: readString(item['label']) ?? '',
    description: readString(item['description']) ?? '',
    preciseLocation: readString(item['preciseLocation']) ?? '',
    imageLookupMethod: readString(item['imageLookupMethod']) ?? '',
    valueType: readString(item['valueType']) ?? 'string',
    cardinality: readString(item['cardinality']) === 'repeatable' ? 'repeatable' : 'single',
    componentType: readString(item['componentType']) ?? '',
    defaultUnit: readString(item['defaultUnit']) ?? '',
    allowedUnits: readStringArray(item['allowedUnits']).join(', '),
    required: item['required'] === true,
    active: item['active'] !== false,
    aliases: readStringArray(item['aliases']).join(', '),
    enums: readObjectArray(item['enumValues']).map((entry) => ({
      code: readString(entry['code']) ?? '',
      labels: readStringArray(entry['labels']).join(', ')
    })),
    rules: readObjectArray(item['rules']).map(ruleDraftFromObject),
    ontologyPropertyCode: readString(item['ontologyPropertyCode']) ?? ''
  }
}

function EnumEditor({
  entries,
  text,
  onChange
}: {
  entries: EnumDraft[]
  text: RegistryText
  onChange: (entries: EnumDraft[]) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{text.enumValues}</h3>
        <Button variant="outline" size="xs" onClick={() => onChange([...entries, { code: '', labels: '' }])}>
          {text.addEnum}
        </Button>
      </div>
      {entries.map((entry, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
          <Input
            aria-label={text.enumCode}
            value={entry.code}
            onChange={(event) =>
              onChange(
                entries.map((item, itemIndex) => (itemIndex === index ? { ...item, code: event.target.value } : item))
              )
            }
            placeholder="black"
          />
          <Input
            aria-label={text.enumLabels}
            value={entry.labels}
            onChange={(event) =>
              onChange(
                entries.map((item, itemIndex) => (itemIndex === index ? { ...item, labels: event.target.value } : item))
              )
            }
            placeholder={text.blackBK}
          />
          <Button
            variant="ghost"
            size="xs"
            className="text-destructive"
            onClick={() => onChange(entries.filter((_, itemIndex) => itemIndex !== index))}
          >
            {text.remove}
          </Button>
        </div>
      ))}
    </div>
  )
}

function RuleEditor({
  rules,
  text,
  onChange
}: {
  rules: RuleDraft[]
  text: RegistryText
  onChange: (rules: RuleDraft[]) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-medium">{text.controlledRules}</h3>
          <p className="text-xs text-muted-foreground">
            {text.scriptsAndArbitraryExpressionsAreNeverExecuted}
          </p>
        </div>
        <Button variant="outline" size="xs" onClick={() => onChange([...rules, emptyRuleDraft()])}>
          {text.addRule}
        </Button>
      </div>
      {rules.map((rule, index) => (
        <Card key={index} className="gap-3 p-3 shadow-none">
          <div className="flex items-center gap-2">
            <Select value={rule.type} onValueChange={(value) => updateRule(onChange, rules, index, 'type', value)}>
              <SelectTrigger className="w-[190px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RULE_TYPES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto text-destructive"
              onClick={() => onChange(rules.filter((_, itemIndex) => itemIndex !== index))}
            >
              {text.remove}
            </Button>
          </div>
          <RuleFields rule={rule} index={index} rules={rules} onChange={onChange} text={text} />
        </Card>
      ))}
    </div>
  )
}

function RuleFields({
  rule,
  index,
  rules,
  onChange,
  text
}: {
  rule: RuleDraft
  index: number
  rules: RuleDraft[]
  onChange: (rules: RuleDraft[]) => void
  text: RegistryText
}) {
  const field = (key: keyof RuleDraft, placeholder: string, type = 'text') => (
    <Input
      type={type}
      value={rule[key]}
      placeholder={placeholder}
      onChange={(event) => updateRule(onChange, rules, index, key, event.target.value)}
    />
  )
  if (rule.type === 'unit_conversion')
    return (
      <div className="grid gap-2 sm:grid-cols-3">
        {field('from', text.fromUnit)}
        {field('to', text.toUnit)}
        {field('multiplier', text.multiplier, 'number')}
      </div>
    )
  if (rule.type === 'enum_mapping')
    return (
      <Field label={text.mappingsRawCodeCommaSeparated}>
        {field('mapping', '黑=black, BK=black')}
      </Field>
    )
  if (rule.type === 'compare')
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {field('left', text.leftAttribute)}
        <Select
          value={rule.operator || 'lt'}
          onValueChange={(value) => updateRule(onChange, rules, index, 'operator', value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['lt', 'lte', 'eq', 'gte', 'gt'].map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {field('right', text.rightAttributeOrNumber)}
        {field('message', text.failureMessage)}
      </div>
    )
  if (rule.type === 'count')
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {field('componentType', text.componentType)}
        <Select
          value={rule.operator || 'eq'}
          onValueChange={(value) => updateRule(onChange, rules, index, 'operator', value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {['eq', 'lte', 'gte'].map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {field('expectedAttribute', text.expectedAttribute)}
        {field('message', text.failureMessage)}
      </div>
    )
  if (rule.type === 'sum')
    return (
      <div className="grid gap-2 sm:grid-cols-2">
        {field('sources', text.sourcesCommaSeparated)}
        {field('target', text.targetAttribute)}
        {field('tolerance', text.tolerance, 'number')}
        {field('message', text.failureMessage)}
      </div>
    )
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <Select
        value={rule.operation || 'copy'}
        onValueChange={(value) => updateRule(onChange, rules, index, 'operation', value)}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {['copy', 'sum', 'count'].map((value) => (
            <SelectItem key={value} value={value}>
              {value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {field('sources', text.sourcesCommaSeparated)}
      {field('target', text.targetAttribute)}
      {field('unit', text.unitOptional)}
    </div>
  )
}

function ruleDraftToObject(rule: RuleDraft): RegistryObject {
  if (rule.type === 'unit_conversion')
    return { type: rule.type, from: rule.from, to: rule.to, multiplier: Number(rule.multiplier) }
  if (rule.type === 'enum_mapping') return { type: rule.type, mapping: parseStringPairs(rule.mapping) }
  if (rule.type === 'compare')
    return {
      type: rule.type,
      left: rule.left,
      operator: rule.operator || 'lt',
      right: numericOrString(rule.right),
      message: rule.message
    }
  if (rule.type === 'count')
    return {
      type: rule.type,
      componentType: rule.componentType,
      operator: rule.operator || 'eq',
      expectedAttribute: rule.expectedAttribute,
      message: rule.message
    }
  if (rule.type === 'sum')
    return {
      type: rule.type,
      sources: splitList(rule.sources),
      target: rule.target,
      tolerance: optionalNumber(rule.tolerance),
      message: rule.message
    }
  return {
    type: 'derive',
    operation: rule.operation || 'copy',
    sources: splitList(rule.sources),
    target: rule.target,
    unit: optional(rule.unit)
  }
}

function ruleDraftFromObject(value: RegistryObject): RuleDraft {
  return {
    ...emptyRuleDraft(),
    type: readString(value['type']) ?? 'compare',
    from: readString(value['from']) ?? '',
    to: readString(value['to']) ?? '',
    multiplier: stringValue(value['multiplier']),
    mapping: objectStringPairs(value['mapping']),
    left: readString(value['left']) ?? '',
    operator: readString(value['operator']) ?? '',
    right: stringValue(value['right']),
    message: readString(value['message']) ?? '',
    componentType: readString(value['componentType']) ?? '',
    expectedAttribute: readString(value['expectedAttribute']) ?? '',
    sources: readStringArray(value['sources']).join(', '),
    target: readString(value['target']) ?? '',
    tolerance: stringValue(value['tolerance']),
    operation: readString(value['operation']) ?? '',
    unit: readString(value['unit']) ?? ''
  }
}

function emptyRuleDraft(): RuleDraft {
  return {
    type: 'compare',
    from: '',
    to: '',
    multiplier: '',
    mapping: '',
    left: '',
    operator: 'lt',
    right: '',
    message: '',
    componentType: '',
    expectedAttribute: '',
    sources: '',
    target: '',
    tolerance: '',
    operation: 'copy',
    unit: ''
  }
}
function emptyMappingColumn(): MappingColumnDraft {
  return { column: '', header: '', attributeCode: '', componentPath: '', externalContextKey: '', formatter: 'plain' }
}
function mappingColumnFromItem(item: RegistryObject): MappingColumnDraft {
  return {
    column: readString(item['column']) ?? '',
    header: readString(item['header']) ?? '',
    attributeCode: readString(item['attributeCode']) ?? '',
    componentPath: readString(item['componentPath']) ?? '',
    externalContextKey: readString(item['externalContextKey']) ?? '',
    formatter: readString(item['formatter']) ?? 'plain'
  }
}

function RegistryTableCard({
  loading,
  empty,
  emptyText,
  fillAvailableHeight = false,
  children
}: {
  loading: boolean
  empty: boolean
  emptyText: string
  fillAvailableHeight?: boolean
  children: React.ReactNode
}) {
  return (
    <Card className={cn('relative gap-0 overflow-hidden py-0 shadow-none', fillAvailableHeight ? 'min-h-0 flex-1' : 'min-h-[280px]')}>
      {loading && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-background/70 text-sm text-muted-foreground backdrop-blur-[1px]">
          {emptyText.includes('No ') ? 'Loading…' : '正在加载…'}
        </div>
      )}
      {!loading && empty ? (
        <EmptyState text={emptyText} fillAvailableHeight={fillAvailableHeight} />
      ) : (
        <CardContent className={cn('overflow-auto p-0', fillAvailableHeight && 'min-h-0 flex-1')}>{children}</CardContent>
      )}
    </Card>
  )
}
function EmptyState({ text, fillAvailableHeight = false }: { text: string; fillAvailableHeight?: boolean }) {
  return <div className={cn('grid place-items-center text-sm text-muted-foreground', fillAvailableHeight ? 'min-h-0 flex-1' : 'min-h-[280px]')}>{text}</div>
}
function Pager({
  data,
  load,
  text
}: {
  data: RegistryData
  load: (overrides?: Partial<RegistryQuery>) => Promise<void>
  text: RegistryText
}) {
  return (
    <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
      <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => void load({ page: data.page - 1 })}>
        {text.previous}
      </Button>
      <span className="min-w-16 text-center tabular-nums">
        {data.page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={data.page * data.pageSize >= data.total}
        onClick={() => void load({ page: data.page + 1 })}
      >
        {text.next}
      </Button>
    </div>
  )
}
function VersionBadge({ value, status }: { value?: string; status: string }) {
  return value ? (
    <Badge
      variant="outline"
      className={
        status === 'active'
          ? 'xui-status-success'
          : 'xui-status-info'
      }
    >
      {value}
    </Badge>
  ) : (
    <span className="text-muted-foreground">—</span>
  )
}
function StatusBadge({ value }: { value?: string }) {
  const status = value ?? 'unknown'
  return (
    <Badge
      variant="outline"
      className={cn(
        ['active', 'applied', 'published'].includes(status) &&
          'xui-status-success',
        ['draft', 'previewed', 'modified', 'added'].includes(status) &&
          'xui-status-info',
        ['failed', 'deprecated', 'removed', 'inactive'].includes(status) &&
          'border-destructive/30 bg-destructive/10 text-destructive'
      )}
    >
      {status}
    </Badge>
  )
}
function Info({ label, value, mono, wide }: { label: string; value?: string; mono?: boolean; wide?: boolean }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('mt-1 text-sm [overflow-wrap:anywhere]', mono && 'font-mono text-xs')}>{value || '—'}</div>
    </div>
  )
}
function FormGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>
}
function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  const id = React.useId()
  return (
    <div className={cn('space-y-1.5', wide && 'sm:col-span-2')}>
      <Label htmlFor={id}>{label}</Label>
      {React.isValidElement(children)
        ? React.cloneElement(children, { id } as React.HTMLAttributes<HTMLElement>)
        : children}
    </div>
  )
}
function ToggleField({
  label,
  checked,
  onCheckedChange
}: {
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  const id = React.useId()
  return (
    <div className="flex items-center gap-2">
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  )
}

function emptyRegistryData(): RegistryData {
  return { items: [], total: 0, page: 1, pageSize: 25, registry: {} }
}
function isDetailResource(value: string): value is Exclude<RegistryResource, 'categories' | 'version_diff'> {
  return RESOURCES.some((item) => item.value === value)
}
function readString(value: RegistryValue | undefined): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}
function readNumber(value: RegistryValue | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}
function readStringArray(value: RegistryValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}
function readObjectArray(value: RegistryValue | undefined): RegistryObject[] {
  return Array.isArray(value) ? value.filter(isRegistryObject) : []
}
function isRegistryObject(value: RegistryValue): value is RegistryObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function formatDate(value: RegistryValue | undefined, locale: string): string {
  const raw = readString(value)
  if (!raw) return '—'
  const date = new Date(raw)
  return Number.isNaN(date.getTime())
    ? raw
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
function compactObject(value: RegistryValue | undefined): string {
  if (value === undefined || value === null) return '—'
  if (typeof value !== 'object') return String(value)
  const text = JSON.stringify(value)
  return text.length > 240 ? `${text.slice(0, 237)}…` : text
}
function splitList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,，;；\n]/)
        .map((item) => item.trim())
        .filter(Boolean)
    )
  ]
}
function optional(value: string): string | undefined {
  return value.trim() || undefined
}
function optionalNumber(value: string): number | undefined {
  const number = Number(value)
  return value.trim() && Number.isFinite(number) ? number : undefined
}
function numericOrString(value: string): string | number {
  const number = Number(value)
  return value.trim() && Number.isFinite(number) ? number : value.trim()
}
function stringValue(value: RegistryValue | undefined): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}
function parseStringPairs(value: string): RegistryObject {
  const result: RegistryObject = {}
  splitList(value).forEach((pair) => {
    const [left, ...right] = pair.split('=')
    if (left?.trim() && right.join('=').trim()) result[left.trim()] = right.join('=').trim()
  })
  return result
}
function objectStringPairs(value: RegistryValue | undefined): string {
  if (!isRegistryObjectValue(value)) return ''
  return Object.entries(value)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([key, item]) => `${key}=${item}`)
    .join(', ')
}
function isRegistryObjectValue(value: RegistryValue | undefined): value is RegistryObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function parseNumberPairs(value: string): RegistryObject {
  const result: RegistryObject = {}
  splitList(value).forEach((pair) => {
    const [key, raw] = pair.split('=')
    const number = Number(raw)
    if (key?.trim() && Number.isInteger(number) && number > 0) result[key.trim()] = number
  })
  return result
}
function objectNumberPairs(value: RegistryValue | undefined): string {
  if (!isRegistryObjectValue(value)) return ''
  return Object.entries(value)
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
    .map(([key, item]) => `${key}=${item}`)
    .join(', ')
}
function updateRule(
  onChange: (rules: RuleDraft[]) => void,
  rules: RuleDraft[],
  index: number,
  key: keyof RuleDraft,
  value: string
) {
  onChange(rules.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)))
}
function updateMappingColumn(
  setter: React.Dispatch<React.SetStateAction<MappingColumnDraft[]>>,
  index: number,
  key: keyof MappingColumnDraft,
  value: string
) {
  setter((current) => current.map((item, itemIndex) => (itemIndex === index ? { ...item, [key]: value } : item)))
}
function nextPatchVersion(value: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value)
  return match ? `${match[1]}.${match[2]}.${Number(match[3]) + 1}` : `${value}.1`
}

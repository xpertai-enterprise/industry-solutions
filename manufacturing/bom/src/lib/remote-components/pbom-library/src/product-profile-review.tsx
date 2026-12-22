import * as React from 'react'
import {
  BotIcon,
  CheckmarkCircle02Icon,
  FileSpreadsheetIcon,
  PencilLineIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  TagsIcon,
  Undo02Icon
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import type { RemoteLocale } from '../../i18n'

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }

interface ReviewRequest {
  decision: 'confirmed' | 'pending'
  keys: string[]
}

const LABELS = {
  'en-US': {
    noRoot: 'Select a Standard PBOM to view its details.', noProfile: 'This Standard PBOM has no associated product profile.', noProfileHint: 'Select a published Super BOM version, then parse and map this PBOM against its dynamic contract.', noAttributes: 'No basic attributes are available for candidate matching.', maintain: 'Maintain base profile', understand: 'Select Super BOM and map', remap: 'Change target / remap', summary: 'Profile summary', status: 'Status', source: 'Profile source', version: 'Profile revision', target: 'Target Super BOM', complete: 'Contract complete', incomplete: 'Contract incomplete', basicAttributes: 'Basic attributes', attribute: 'Attribute', key: 'Attribute key', value: 'Value', normalized: 'Normalized value', evidence: 'Evidence', actions: 'Actions', required: 'Required', confirm: 'Confirm', returnPending: 'Return to pending', selected: 'selected', confirmSelected: 'Confirm selected', activate: 'Confirm and activate', active: 'Profile active', cancel: 'Cancel', confirmReviewTitle: 'Confirm selected attributes?', returnReviewTitle: 'Return selected attributes to pending?', confirmReviewDescription: 'The selected values will be accepted as human-reviewed attributes.', returnReviewDescription: 'The selected values will require human confirmation again, and an active profile will be deactivated.', applyReview: 'Apply review', activateTitle: 'Confirm and activate this profile?', activateDescription: 'The profile will become eligible for Standard PBOM candidate matching in Quick Quotation.', confirmActivate: 'Confirm and activate', pendingRequired: 'required attributes still need confirmation', selectAllPending: 'Select all unconfirmed attributes', selectAttribute: 'Select attribute'
  },
  'zh-Hans': {
    noRoot: '请选择一套标准 PBOM 查看详情。', noProfile: '当前标准 PBOM 尚未关联产品画像。', noProfileHint: '请先选择已发布的超级 BOM 版本，再按该版本的动态契约解析和映射标准 PBOM。', noAttributes: '当前产品画像没有可用于候选匹配的基础属性。', maintain: '维护基础画像', understand: '选择超级 BOM 并映射', remap: '更换目标 / 重新映射', summary: '画像摘要', status: '状态', source: '画像来源', version: '画像修订号', target: '目标超级 BOM', complete: '契约完整', incomplete: '契约未完整', basicAttributes: '基础属性', attribute: '属性', key: '属性键', value: '属性值', normalized: '归一值', evidence: '证据', actions: '操作', required: '必填', confirm: '确认', returnPending: '退回待确认', selected: '项已选', confirmSelected: '批量确认', activate: '确认并启用画像', active: '画像已启用', cancel: '取消', confirmReviewTitle: '确认所选属性？', returnReviewTitle: '将所选属性退回待确认？', confirmReviewDescription: '所选值将被标记为已经人工确认。', returnReviewDescription: '所选值将重新等待人工确认；如果画像已启用，也会同步停用。', applyReview: '确认操作', activateTitle: '确认并启用此画像？', activateDescription: '启用后，该画像可以参与快速报价的标准 PBOM 候选匹配。', confirmActivate: '确认并启用', pendingRequired: '个必填属性仍待确认', selectAllPending: '选择全部未确认属性', selectAttribute: '选择属性'
  }
} as const

export function ProductProfileReviewView({
  root,
  profile,
  locale,
  busy,
  busyAction,
  onUnderstand,
  onMaintain,
  onReview,
  onActivate
}: {
  root?: JsonObject
  profile?: JsonObject
  locale: RemoteLocale
  busy: boolean
  busyAction: string
  onUnderstand: () => void
  onMaintain: () => void
  onReview: (keys: string[], decision: 'confirmed' | 'pending') => void
  onActivate: () => void
}) {
  const t = LABELS[locale]
  const [selectedKeys, setSelectedKeys] = React.useState<string[]>([])
  const [reviewRequest, setReviewRequest] = React.useState<ReviewRequest>()
  const [activateOpen, setActivateOpen] = React.useState(false)
  React.useEffect(() => setSelectedKeys([]), [root?.['id'], profile?.['profileVersion']])

  if (!root) return <EmptyState icon={<Icon icon={FileSpreadsheetIcon} className="size-8"/>} title={t.noRoot}/>
  if (!profile) return <EmptyState
    icon={<Icon icon={BotIcon} className="size-8"/>}
    title={t.noProfile}
    description={t.noProfileHint}
    actions={<>
      <Button size="sm" className="gap-2" disabled={busy} onClick={onUnderstand}>
        {busyAction === `understand:${stringValue(root['id'])}` ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={BotIcon} className="size-4"/>}
        {t.understand}
      </Button>
      <Button size="sm" variant="outline" className="gap-2" disabled={busy} onClick={onMaintain}>
        <Icon icon={PencilLineIcon} className="size-4"/>{t.maintain}
      </Button>
    </>}
  />

  const attributes = arrayObjects(profile['basicAttributes'])
  const summary = stringValue(profile['summary']) || stringValue(profile['title']) || '—'
  const contract = objectValue(profile['superBomContract'])
  const target = objectValue(contract?.['target'])
  const requiredKeys = new Set(arrayObjects(contract?.['features']).filter((feature) => feature['required'] === true).map((feature) => normalizeKey(stringValue(feature['key']))))
  const validation = objectValue(profile['mappingValidation'])
  const mappingComplete = validation?.['complete'] === true
  const pendingKeys = attributes.filter((attribute) => stringValue(attribute['status']) !== 'confirmed').map((attribute) => stringValue(attribute['key'])).filter(Boolean)
  const pendingRequiredKeys = attributes.filter((attribute) => requiredKeys.has(normalizeKey(stringValue(attribute['key']))) && stringValue(attribute['status']) !== 'confirmed').map((attribute) => stringValue(attribute['key']))
  const missingRequiredKeys = arrayStrings(validation?.['missingFeatureKeys'])
  const allPendingSelected = pendingKeys.length > 0 && pendingKeys.every((key) => selectedKeys.includes(key))
  const canActivate = mappingComplete && pendingRequiredKeys.length === 0 && missingRequiredKeys.length === 0
  const isActive = stringValue(profile['status']) === 'active'
  const toggleSelected = (key: string, checked: boolean) => setSelectedKeys((current) => checked ? [...new Set([...current, key])] : current.filter((item) => item !== key))

  return <div className="flex h-full min-h-0 flex-col">
    <div className="grid shrink-0 grid-cols-1 gap-2 border-b bg-muted/30 p-3 md:grid-cols-5">
      <ProfileMetric label={t.summary} value={summary}/>
      <ProfileMetric label={t.status} value={profileStatusText(profile['status'], locale)} mono/>
      <ProfileMetric label={t.source} value={profileSourceText(profile['profileSource'], locale)} mono/>
      <ProfileMetric label={t.version} value={jsonDisplayValue(profile['profileVersion']) || stringValue(profile['version']) || '—'} mono/>
      <ProfileMetric label={t.target} value={stringValue(target?.['label']) || '—'}/>
      <div className="flex flex-wrap items-center gap-2 md:col-span-5">
        <Badge variant={mappingComplete ? 'default' : 'secondary'}>{mappingComplete ? t.complete : t.incomplete}</Badge>
        {pendingRequiredKeys.length > 0 && <Badge variant="outline">{pendingRequiredKeys.length} {t.pendingRequired}</Badge>}
        <span className="text-xs text-muted-foreground">{selectedKeys.length} {t.selected}</span>
        <Button size="sm" variant="outline" className="ml-auto gap-2" disabled={busy || selectedKeys.length === 0} onClick={() => setReviewRequest({ decision: 'confirmed', keys: selectedKeys })}>
          {busyAction === 'review_imported_bom_profile_attributes' ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={CheckmarkCircle02Icon} className="size-4"/>}{t.confirmSelected}
        </Button>
        <Button size="sm" className="gap-2" disabled={busy || !canActivate || isActive} onClick={() => setActivateOpen(true)}>
          {busyAction === 'activate_imported_bom_profile' ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={ShieldCheckIcon} className="size-4"/>}{isActive ? t.active : t.activate}
        </Button>
        <Button size="sm" variant="outline" className="gap-2" disabled={busy} onClick={onUnderstand}>
          {busyAction === `understand:${stringValue(root['id'])}` ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={BotIcon} className="size-4"/>}{stringValue(profile['superBomVersionId']) ? t.remap : t.understand}
        </Button>
      </div>
    </div>
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-11 shrink-0 items-center gap-2 border-b px-3"><strong className="text-sm">{t.basicAttributes}</strong><Badge variant="secondary">{attributes.length}</Badge></div>
      {attributes.length ? <div className="min-h-0 flex-1 overflow-auto"><Table variant="sm">
        <TableHeader className="sticky top-0 z-10 bg-background"><TableRow>
          <TableHead className="w-10"><Checkbox aria-label={t.selectAllPending} checked={allPendingSelected} disabled={busy || pendingKeys.length === 0} onCheckedChange={(checked) => setSelectedKeys(checked === true ? pendingKeys : [])}/></TableHead>
          <TableHead className="w-56 whitespace-nowrap">{t.attribute}</TableHead><TableHead className="w-56 whitespace-nowrap">{t.key}</TableHead><TableHead className="w-56 whitespace-nowrap">{t.value}</TableHead><TableHead className="w-56 whitespace-nowrap">{t.normalized}</TableHead><TableHead className="w-32 whitespace-nowrap">{t.status}</TableHead><TableHead className="min-w-64 whitespace-nowrap">{t.evidence}</TableHead><TableHead className="w-36 whitespace-nowrap text-right">{t.actions}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{attributes.map((attribute, index) => {
          const key = stringValue(attribute['key'])
          const confirmed = stringValue(attribute['status']) === 'confirmed'
          const value = jsonDisplayValue(attribute['value'])
          const normalized = jsonDisplayValue(attribute['normalizedValue']) || value
          const evidence = stringValue(attribute['evidenceText'])
          return <TableRow key={`${key}:${index}`}>
            <TableCell><Checkbox aria-label={`${t.selectAttribute} ${key}`} checked={selectedKeys.includes(key)} disabled={busy || confirmed || !key} onCheckedChange={(checked) => toggleSelected(key, checked === true)}/></TableCell>
            <TableCell className="whitespace-nowrap font-medium">{stringValue(attribute['label']) || key || '—'}{requiredKeys.has(normalizeKey(key)) && <Badge variant="outline" className="ml-2">{t.required}</Badge>}</TableCell>
            <TableCell className="whitespace-nowrap font-mono text-xs">{key || '—'}</TableCell><TableCell className="whitespace-nowrap">{value || '—'}</TableCell><TableCell className="whitespace-nowrap font-mono text-xs">{normalized || '—'}</TableCell><TableCell className="whitespace-nowrap"><Badge variant="outline">{profileStatusText(attribute['status'], locale)}</Badge></TableCell>
            <TableCell className="max-w-96 whitespace-nowrap"><Tooltip><TooltipTrigger asChild><span className="block truncate text-muted-foreground">{evidence || '—'}</span></TooltipTrigger><TooltipContent className="max-w-md break-words">{evidence || '—'}</TooltipContent></Tooltip></TableCell>
            <TableCell className="whitespace-nowrap text-right"><Button size="sm" variant="ghost" className="gap-1.5" disabled={busy || !key} onClick={() => setReviewRequest({ decision: confirmed ? 'pending' : 'confirmed', keys: [key] })}>{confirmed ? <Icon icon={Undo02Icon} className="size-3.5"/> : <Icon icon={CheckmarkCircle02Icon} className="size-3.5"/>}{confirmed ? t.returnPending : t.confirm}</Button></TableCell>
          </TableRow>
        })}</TableBody>
      </Table></div> : <EmptyState icon={<Icon icon={TagsIcon} className="size-8"/>} title={t.noAttributes} description={t.noProfileHint}/>}
    </div>
    <AlertDialog open={Boolean(reviewRequest)} onOpenChange={(open) => { if (!open && !busy) setReviewRequest(undefined) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{reviewRequest?.decision === 'pending' ? t.returnReviewTitle : t.confirmReviewTitle}</AlertDialogTitle><AlertDialogDescription>{reviewRequest?.decision === 'pending' ? t.returnReviewDescription : t.confirmReviewDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => { if (reviewRequest) onReview(reviewRequest.keys, reviewRequest.decision); setReviewRequest(undefined) }}>{t.applyReview}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={activateOpen} onOpenChange={(open) => { if (!busy) setActivateOpen(open) }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.activateTitle}</AlertDialogTitle><AlertDialogDescription>{t.activateDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={busy}>{t.cancel}</AlertDialogCancel><AlertDialogAction disabled={busy || !canActivate} onClick={() => { setActivateOpen(false); onActivate() }}>{t.confirmActivate}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div>
}

function EmptyState({ icon, title, description, actions }: { icon: React.ReactNode; title: string; description?: string; actions?: React.ReactNode }) {
  return <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground"><div>{icon}</div><strong className="text-sm text-foreground">{title}</strong>{description && <p className="max-w-md text-xs leading-5">{description}</p>}{actions && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div>}</div>
}

function ProfileMetric({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return <div className="min-w-0 rounded-md border bg-card p-3"><span className="block text-xs text-muted-foreground">{label}</span><Tooltip><TooltipTrigger asChild><strong className={`mt-1 block truncate text-sm ${mono ? 'font-mono' : ''}`}>{value}</strong></TooltipTrigger><TooltipContent className="max-w-md break-words">{value}</TooltipContent></Tooltip></div>
}

const PROFILE_STATUS_LABELS: Readonly<Record<RemoteLocale, Readonly<Record<string, string>>>> = {
  'en-US': { pending: 'Pending', confirmed: 'Confirmed', active: 'Active', archived: 'Archived', failed: 'Failed', missing: 'Missing', derived: 'Derived' },
  'zh-Hans': { pending: '待确认', confirmed: '已确认', active: '生效', archived: '已归档', failed: '失败', missing: '缺失', derived: '派生' }
}
const PROFILE_SOURCE_LABELS: Readonly<Record<RemoteLocale, Readonly<Record<string, string>>>> = {
  'en-US': { imported_bom: 'Imported PBOM', manual: 'Manual', contract_reference: 'Contract reference' },
  'zh-Hans': { imported_bom: '导入 PBOM', manual: '人工维护', contract_reference: '合同参考' }
}
function profileStatusText(value: JsonValue | undefined, locale: RemoteLocale) { const status = stringValue(value); return status ? PROFILE_STATUS_LABELS[locale][status] ?? status : '—' }
function profileSourceText(value: JsonValue | undefined, locale: RemoteLocale) { const source = stringValue(value); return source ? PROFILE_SOURCE_LABELS[locale][source] ?? source : '—' }
function isObject(value: JsonValue | undefined): value is JsonObject { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function objectValue(value: JsonValue | undefined) { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function arrayStrings(value: JsonValue | undefined): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
function stringValue(value: JsonValue | undefined) { return typeof value === 'string' ? value : '' }
function normalizeKey(value: string) { return value.trim().toLocaleLowerCase() }
function jsonDisplayValue(value: JsonValue | undefined): string { if (typeof value === 'string') return value; if (typeof value === 'number' || typeof value === 'boolean') return String(value); if (Array.isArray(value)) return value.map(jsonDisplayValue).filter(Boolean).join(', '); return value ? JSON.stringify(value) : '' }

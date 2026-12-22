import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { Alert02Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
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
  TooltipProvider,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'
import { SuperBomLibrary } from './super-bom-library'
import { createRemoteI18n, defineRemoteMessages, normalizeRemoteLocale, pickLocalizedText, type RemoteLocale } from '../../i18n'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
type Locale = RemoteLocale
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }
type BridgeValue = JsonValue | ArrayBuffer | BridgeObject | BridgeValue[]
interface BridgeObject { [key: string]: BridgeValue | undefined }
interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  locale?: string
  theme?: JsonValue
}
interface Pending { resolve: (message: HostMessage) => void; reject: (error: Error) => void }

let instanceId: string | null = null
let sequence = 0
const pending = new Map<string, Pending>()
let initialize: ((locale: Locale) => void) | undefined
let refreshFromHost: (() => void) | undefined

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeLocale(message.locale)
    document.documentElement.lang = locale
    applyTheme(message.theme)
    initialize?.(locale)
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
    return
  }
  if (message.instanceId === instanceId && message.type === 'hostEvent') {
    refreshFromHost?.()
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const request = pending.get(message.requestId)
  if (!request) return
  pending.delete(message.requestId)
  if (message.type === 'error') request.reject(new Error(message.message ?? 'Remote request failed'))
  else request.resolve(message)
})

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function request(type: string, body: BridgeObject, transfer: Transferable[] = []): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
  })
}

function requestData(parameters: JsonObject = {}): Promise<HostMessage> {
  return request('requestData', { query: { page: 1, pageSize: 100, parameters } })
}

function executeAction(actionKey: string, input: JsonObject = {}): Promise<HostMessage> {
  return request('executeAction', { actionKey, input })
}

function requestFileAccess(fileKey: string, targetId: string): Promise<HostMessage> {
  return request('requestFileAccess', { fileKey, targetId, purpose: 'download' })
}

async function executeFileAction(actionKey: string, file: File, input: JsonObject): Promise<HostMessage> {
  const buffer = await file.arrayBuffer()
  return request('executeFileAction', {
    actionKey,
    input,
    file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer }
  }, [buffer])
}

const COPY = defineRemoteMessages({
  'en-US': {
    error: 'Super BOM operation failed', importTitle: 'Import Super BOM workbook', importDescription: 'Use Features, Nodes and Rules worksheets; Nodes is required.',
    file: 'Workbook', familyCode: 'Family code', familyName: 'Family name', version: 'Version', publish: 'Publish after import', overwriteDraft: 'Overwrite current draft', overwriteHint: 'Replaces all Features, source bindings, nodes and rules in the selected draft.', cancel: 'Cancel', import: 'Import', genericActionError: 'Quick quotation action failed'
  },
  'zh-Hans': {
    error: '超级 BOM 操作失败', importTitle: '导入超级 BOM 工作簿', importDescription: '工作簿使用 Features、FeatureBindings、Nodes、Rules 四张表；Nodes 为必需。',
    file: '工作簿', familyCode: '产品族代码', familyName: '产品族名称', version: '版本', publish: '导入后直接发布', overwriteDraft: '覆盖当前草稿', overwriteHint: '将整体替换当前草稿的产品特征、来源绑定、结构节点和配置规则。', cancel: '取消', import: '导入', genericActionError: '快速报价操作失败，请检查当前阶段状态和输入。'
  }
})

function App() {
  const [locale, setLocale] = React.useState<Locale>('en-US')
  const [ready, setReady] = React.useState(false)
  const [families, setFamilies] = React.useState<JsonObject[]>([])
  const [familyId, setFamilyId] = React.useState('')
  const [versionId, setVersionId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [importOpen, setImportOpen] = React.useState(false)
  const [importError, setImportError] = React.useState('')
  const selection = React.useRef({ familyId: '', versionId: '' })
  const t = createRemoteI18n(COPY, locale).messages

  React.useEffect(() => {
    initialize = (nextLocale) => { setLocale(nextLocale); setReady(true) }
    post('ready')
    return () => { initialize = undefined }
  }, [])

  React.useEffect(() => { selection.current = { familyId, versionId } }, [familyId, versionId])

  const loadLibrary = React.useCallback(async (preferredFamilyId?: string, preferredVersionId?: string) => {
    const response = await requestData({ table: 'super_bom_library' })
    const root = responseRoot(response)
    const meta = objectValue(root['meta']) ?? root
    const table = objectValue(meta['table']) ?? meta
    const nextFamilies = arrayObjects(table['items'])
    const nextFamilyId = preferredFamilyId || selection.current.familyId || stringValue(nextFamilies[0]?.['id'])
    const family = nextFamilies.find((item) => stringValue(item['id']) === nextFamilyId) ?? nextFamilies[0]
    const versions = arrayObjects(family?.['versions'])
    const requestedVersionId = preferredVersionId || selection.current.versionId
    const version = versions.find((item) => stringValue(item['id']) === requestedVersionId)
      ?? versions.find((item) => stringValue(item['id']) === stringValue(family?.['activeVersionId']))
      ?? versions[0]
    setFamilies(nextFamilies)
    setFamilyId(stringValue(family?.['id']))
    setVersionId(stringValue(version?.['id']))
    if (!version) setDetail(undefined)
  }, [])

  const loadDetail = React.useCallback(async (id: string) => {
    const response = await requestData({ table: 'super_bom_version', versionId: id })
    setDetail(objectValue(responseRoot(response)['item']))
  }, [])

  React.useEffect(() => {
    if (!ready) return
    setBusy(true)
    loadLibrary().catch((cause) => setError(errorText(cause))).finally(() => setBusy(false))
  }, [loadLibrary, ready])

  React.useEffect(() => {
    if (!versionId) { setDetail(undefined); return }
    setBusy(true)
    loadDetail(versionId).catch((cause) => setError(errorText(cause))).finally(() => setBusy(false))
  }, [loadDetail, versionId])

  const runAction = React.useCallback(async (key: string, input: JsonObject = {}): Promise<JsonObject | undefined> => {
    setBusy(true); setError('')
    try {
      const response = await executeAction(key, input)
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
      const data = objectValue(result['data'])
      const nestedFamily = objectValue(data?.['family'])
      const nestedVersion = objectValue(data?.['version'])
      const preferredFamilyId = stringValue(nestedFamily?.['id']) || stringValue(data?.['familyId']) || (key === 'create_super_bom_family' ? stringValue(data?.['id']) : familyId)
      const preferredVersionId = stringValue(nestedVersion?.['id']) || (key.includes('draft') ? stringValue(data?.['id']) : key === 'delete_super_bom_draft' ? '' : versionId)
      await loadLibrary(preferredFamilyId, preferredVersionId)
      if (nestedVersion && Array.isArray(data?.['features']) && Array.isArray(data?.['nodes']) && Array.isArray(data?.['rules'])) setDetail(data)
      return data
    } catch (cause) {
      setError(errorText(cause))
      return undefined
    } finally { setBusy(false) }
  }, [familyId, loadLibrary, locale, t.error, versionId])

  const refresh = React.useCallback(async () => {
    setBusy(true); setError('')
    try {
      await loadLibrary()
      if (selection.current.versionId) await loadDetail(selection.current.versionId)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }, [loadDetail, loadLibrary])

  React.useEffect(() => {
    refreshFromHost = () => { void refresh() }
    return () => { refreshFromHost = undefined }
  }, [refresh])

  const downloadTemplate = React.useCallback(async () => {
    if (!versionId) return
    setBusy(true); setError('')
    try {
      const response = await executeAction('download_super_bom_template', { versionId, locale })
      const root = responseRoot(response)
      if (root['success'] === false) throw new Error(actionErrorMessage(root, locale, t.error))
      const file = objectValue(objectValue(root['data'])?.['file'])
      const fileKey = stringValue(file?.['fileKey']) || stringValue(file?.['id'])
      const targetId = stringValue(file?.['targetId']) || versionId
      if (!fileKey || !targetId) throw new Error('Workspace file key is unavailable')
      const grant = responseRoot(await requestFileAccess(fileKey, targetId))
      await downloadWorkspaceFile({
        ...file,
        url: stringValue(grant['url']),
        name: stringValue(grant['fileName']) || stringValue(file?.['name'])
      })
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }, [locale, t.error, versionId])

  const selectedFamily = families.find((item) => stringValue(item['id']) === familyId)
  const selectedVersion = arrayObjects(selectedFamily?.['versions']).find((item) => stringValue(item['id']) === versionId)

  return <TooltipProvider>
    <div className="qq-shell">
      <SuperBomLibrary
        families={families}
        familyId={familyId}
        versionId={versionId}
        detail={detail}
        locale={locale}
        busy={busy}
        error={error}
        onSelectFamily={(id) => {
          const family = families.find((item) => stringValue(item['id']) === id)
          const versions = arrayObjects(family?.['versions'])
          const version = versions.find((item) => stringValue(item['id']) === stringValue(family?.['activeVersionId'])) ?? versions[0]
          setFamilyId(id)
          setVersionId(stringValue(version?.['id']))
        }}
        onSelectVersion={setVersionId}
        onAction={runAction}
        onImport={() => { setError(''); setImportError(''); setImportOpen(true) }}
        onDownloadTemplate={downloadTemplate}
        onRefresh={refresh}
      />
    </div>
    <ImportDialog
      open={importOpen}
      onOpenChange={(open) => { setImportOpen(open); if (!open) setImportError('') }}
      locale={locale}
      busy={busy}
      error={importError}
      family={selectedFamily}
      version={selectedVersion}
      onImport={async (file, input) => {
        setBusy(true); setError(''); setImportError('')
        try {
          const response = await executeFileAction('import_super_bom_workbook', file, input)
          const root = responseRoot(response)
          if (root['success'] === false) throw new Error(actionErrorMessage(root, locale, t.error))
          setImportOpen(false)
          await loadLibrary()
        } catch (cause) { setImportError(errorText(cause)) } finally { setBusy(false) }
      }}
    />
  </TooltipProvider>
}

function ImportDialog({ open, onOpenChange, locale, busy, error, family, version: selectedVersion, onImport }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale; busy: boolean; error: string; family?: JsonObject; version?: JsonObject; onImport: (file: File, input: JsonObject) => Promise<void> }) {
  const t = createRemoteI18n(COPY, locale).messages
  const [file, setFile] = React.useState<File>()
  const [familyCode, setFamilyCode] = React.useState('')
  const [familyName, setFamilyName] = React.useState('')
  const [version, setVersion] = React.useState('1.0.0')
  const [publish, setPublish] = React.useState(false)
  const canOverwrite = stringValue(selectedVersion?.['status']) === 'draft'
  const [overwrite, setOverwrite] = React.useState(canOverwrite)
  React.useEffect(() => {
    if (!open) return
    setFile(undefined)
    setFamilyCode(stringValue(family?.['code']))
    setFamilyName(stringValue(family?.['name']))
    setVersion(canOverwrite ? stringValue(selectedVersion?.['version']) : '')
    setPublish(false)
    setOverwrite(canOverwrite)
  }, [canOverwrite, family, open, selectedVersion])
  const valid = overwrite
    ? Boolean(file && stringValue(selectedVersion?.['id']))
    : Boolean(file && familyCode.trim() && version.trim())
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{t.importTitle}</DialogTitle><DialogDescription>{t.importDescription}</DialogDescription></DialogHeader>{error && <div className="qq-alert" role="alert"><Icon icon={Alert02Icon} size={15}/><span>{error}</span></div>}<div className="qq-dialog-fields"><Field label={t.file}><Input key={open ? 'open' : 'closed'} type="file" accept=".xlsx" disabled={busy} onChange={(event) => setFile(event.target.files?.[0])}/></Field>{canOverwrite && <div className="qq-import-overwrite"><div className="qq-checkbox-field"><Checkbox id="super-bom-overwrite" checked={overwrite} disabled={busy} onCheckedChange={(checked) => setOverwrite(checked === true)}/><Label htmlFor="super-bom-overwrite">{t.overwriteDraft}: {stringValue(family?.['code'])} / {stringValue(selectedVersion?.['version'])}</Label></div><small>{t.overwriteHint}</small></div>}<Field label={t.familyCode}><Input value={familyCode} disabled={busy || overwrite} onChange={(event) => setFamilyCode(event.target.value)}/></Field><Field label={t.familyName}><Input value={familyName} disabled={busy || overwrite} onChange={(event) => setFamilyName(event.target.value)}/></Field><Field label={t.version}><Input value={version} disabled={busy || overwrite} onChange={(event) => setVersion(event.target.value)}/></Field><div className="qq-checkbox-field"><Checkbox id="super-bom-publish" checked={publish} disabled={busy} onCheckedChange={(checked) => setPublish(checked === true)}/><Label htmlFor="super-bom-publish">{t.publish}</Label></div></div><DialogFooter><Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={busy || !valid} onClick={() => { if (!file) return; void onImport(file, overwrite ? { targetVersionId: stringValue(selectedVersion?.['id']), expectedRevision: numberValue(selectedVersion?.['revision']), publish } : { familyCode: familyCode.trim(), familyName: familyName.trim(), version: version.trim(), publish }) }}>{busy ? '…' : t.import}</Button></DialogFooter></DialogContent></Dialog>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="qq-field"><Label>{label}</Label>{children}</div>
}

function responseRoot(response: HostMessage): JsonObject {
  return objectValue(response['result']) ?? objectValue(response['data']) ?? objectValue(response['payload']) ?? response
}
function actionErrorMessage(result: JsonObject, locale: Locale, fallback: string): string {
  const data = objectValue(result['data'])
  const detail = localizedValue(data?.['errorMessage'], locale)
  const raw = stringValue(data?.['error'])
  const generic = createRemoteI18n(COPY, locale).messages.genericActionError
  if (detail && raw && detail.includes(generic) && detail !== raw) return `${detail} ${raw}`
  return detail || raw || localizedValue(result['message'], locale) || fallback
}
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
function errorText(error: unknown): string { return error instanceof Error ? error.message : 'Unknown error' }
async function downloadWorkspaceFile(file: JsonObject | undefined): Promise<void> {
  const url = stringValue(file?.['url']) || stringValue(file?.['previewUrl'])
  if (!url) throw new Error('Workspace file URL is unavailable')
  const response = await fetch(url, { credentials: 'include' })
  if (!response.ok) throw new Error(`Download failed (${response.status})`)
  const blobUrl = URL.createObjectURL(await response.blob())
  try {
    const anchor = document.createElement('a')
    anchor.href = blobUrl
    anchor.download = stringValue(file?.['name']) || 'super-bom-import-template.xlsx'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally { window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1_000) }
}
const normalizeLocale = normalizeRemoteLocale
function localizedMessage(value: JsonValue | undefined, locale: Locale): string { return pickLocalizedText(value, locale) }
function localizedValue(value: JsonValue | undefined, locale: Locale): string { return stringValue(value) || localizedMessage(value, locale) }
function applyTheme(theme: JsonValue | undefined) {
  const object = objectValue(theme)
  const mode = typeof theme === 'string' ? theme : stringValue(object?.['mode'])
  document.documentElement.classList.toggle('dark', mode === 'dark')
  document.documentElement.style.colorScheme = mode === 'dark' ? 'dark' : 'light'
  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (remoteUi && typeof remoteUi === 'object') {
    const apply = Reflect.get(remoteUi, 'applyTheme')
    if (typeof apply === 'function') Reflect.apply(apply, remoteUi, [theme])
  }
  installShadcnThemeVars({ density: stringValue(object?.['density']) === 'compact' ? 'compact' : 'default' })
}

createRoot(document.getElementById('root')!).render(<App/>)

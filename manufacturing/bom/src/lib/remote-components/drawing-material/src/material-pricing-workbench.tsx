import * as React from 'react'
import {
  CheckmarkCircle02Icon,
  Download01Icon,
  FlaskConicalIcon,
  RefreshCwIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Card,
  CardContent,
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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, formatRemoteDate, formatRemoteMessage, type DrawingMaterialLocale } from './i18n'
import type { RemoteObject, RemoteValue } from './remote-json-types'

interface PriceListRecord {
  id: string
  name: string
  currency: string
  sourceType: string
  externalSystem?: string
  status: string
  entryCount: number
  updatedAt?: string
}

interface PriceEntryRecord {
  id: string
  materialNo: string
  description?: string
  specification?: string
  categoryCode?: string
  unit: string
  currency: string
  unitPrice: number
  referenceFileName?: string
  sourceType: string
  characteristicCount: number
  status: string
  updatedAt?: string
}

interface MaterialPricingWorkbenchProps {
  locale: DrawingMaterialLocale
  ready: boolean
  refreshToken: number
  requestData: (query: RemoteObject) => Promise<RemoteObject>
  executeAction: (actionKey: string, input: RemoteObject) => Promise<RemoteObject>
  executeFileAction: (file: File, input: RemoteObject) => Promise<RemoteObject>
  downloadFile: (file: RemoteObject, fallbackName: string) => Promise<void>
  onError: (message: string) => void
}

const TEXT = defineRemoteMessages({
  'zh-Hans': {
    title: '价格表', listVersion: '价格版本', allLists: '全部价格版本', import: '导入价格表', simulate: '生成模拟价格', refresh: '刷新',
    downloadTemplate: '下载模板', templateHint: '下载标准价格表 Excel 导入模板和填写说明。',
    search: '搜索物料号、描述或规格', empty: '暂无价格数据，请导入 Excel 或生成模拟价格。',
    materialNo: '物料号', description: '物料描述', specification: '规格', category: '类别', unit: '单位',
    price: '未税单价', source: '来源', reference: '参考图纸', characteristics: '特性数', updatedAt: '更新时间',
    manual: '手工导入', external: '外部系统', simulated: '模拟', active: '有效', rows: '条价格',
    importHint: '支持 .xlsx、.xls、.csv；至少包含“物料号”和“单价”列。',
    simulatedHint: '按当前已识别图纸生成可追溯的测试价格。', templateUnavailable: '模板文件不可用。', templateFileName: '物料价格导入模板.xlsx',
    importSummary: '已导入 {imported} 条价格，创建 {created} 条标准物料，成功关联 {mapped} 条，待映射 {pending} 条。'
  },
  'en-US': {
    title: 'Price lists', listVersion: 'Price version', allLists: 'All price versions', import: 'Import prices', simulate: 'Generate simulated prices', refresh: 'Refresh',
    downloadTemplate: 'Download template', templateHint: 'Download the standard Excel import template and field instructions.',
    search: 'Search material number, description, or specification', empty: 'No material prices. Import Excel or generate simulated prices.',
    materialNo: 'Material no.', description: 'Description', specification: 'Specification', category: 'Category', unit: 'Unit',
    price: 'Unit price excl. tax', source: 'Source', reference: 'Reference drawing', characteristics: 'Characteristics', updatedAt: 'Updated',
    manual: 'Manual import', external: 'External system', simulated: 'Simulated', active: 'Active', rows: 'prices',
    importHint: 'Supports .xlsx, .xls, and .csv with material number and unit price columns.',
    simulatedHint: 'Create traceable test prices from the currently recognized drawings.', templateUnavailable: 'Template file is unavailable.', templateFileName: 'material-price-import-template.xlsx',
    importSummary: 'Imported {imported} prices, created {created} canonical materials, mapped {mapped}, pending {pending}.'
  }
})

export function MaterialPricingWorkbench(props: MaterialPricingWorkbenchProps): React.ReactElement {
  const text = createRemoteI18n(TEXT, props.locale).messages
  const [lists, setLists] = React.useState<PriceListRecord[]>([])
  const [entries, setEntries] = React.useState<PriceEntryRecord[]>([])
  const [selectedListId, setSelectedListId] = React.useState('all')
  const [search, setSearch] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const uploadRef = React.useRef<HTMLInputElement>(null)

  const load = React.useCallback(async () => {
    if (!props.ready) return
    setBusy(true)
    try {
      const [listResponse, entryResponse] = await Promise.all([
        props.requestData({ table: 'price_lists', page: 1, pageSize: 100 }),
        props.requestData({
          table: 'material_prices',
          page: 1,
          pageSize: 200,
          search: search.trim() || undefined,
          priceListId: selectedListId === 'all' ? undefined : selectedListId
        })
      ])
      setLists(readPriceLists(listResponse))
      setEntries(readPriceEntries(entryResponse))
      props.onError('')
    } catch (reason) {
      props.onError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }, [props.ready, props.requestData, search, selectedListId])

  React.useEffect(() => {
    const timer = window.setTimeout(() => void load().catch((reason) => props.onError(errorMessage(reason))), 150)
    return () => window.clearTimeout(timer)
  }, [load, props.refreshToken])

  const importFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setBusy(true)
    try {
      const response = await props.executeFileAction(file, { currency: 'CNY' })
      const result = readActionData(response)
      setNotice(formatRemoteMessage(text.importSummary, {
        imported: readNumber(result['importedCount']) ?? 0,
        created: readNumber(result['canonicalCreatedCount']) ?? 0,
        mapped: readNumber(result['canonicalMappedCount']) ?? 0,
        pending: readNumber(result['pendingMappingCount']) ?? 0
      }))
      props.onError('')
      await load()
    } catch (reason) {
      props.onError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  const generateSimulated = async () => {
    setBusy(true)
    try {
      await props.executeAction('create_simulated_material_prices', { currency: 'CNY', coverage: 1 })
      setSelectedListId('all')
      await load()
    } catch (reason) {
      props.onError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  const downloadTemplate = async () => {
    setBusy(true)
    try {
      const response = await props.executeAction('download_material_price_template', { locale: props.locale })
      const file = readActionFile(response)
      if (!file) throw new Error(text.templateUnavailable)
      await props.downloadFile(file, text.templateFileName)
      props.onError('')
    } catch (reason) {
      props.onError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  const sourceLabel = (source: string) => source === 'external' ? text.external : source === 'simulated' ? text.simulated : text.manual

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
        <Card className="shrink-0 gap-0 py-0 shadow-none">
          <CardContent className="flex h-11 min-w-0 items-center gap-2 overflow-hidden px-2 py-1.5">
            <span className="hidden shrink-0 text-sm font-semibold 2xl:inline">{text.listVersion}</span>
            <Select value={selectedListId} onValueChange={setSelectedListId}>
              <SelectTrigger className="h-8 min-w-[190px] max-w-[320px] shrink">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{text.allLists}</SelectItem>
                {lists.map((list) => <SelectItem key={list.id} value={list.id}>{list.name} · {list.entryCount}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input
              className="h-8 min-w-[160px] flex-1"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder={text.search}
            />
            <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground xl:inline">{entries.length} {text.rows}</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={text.refresh} disabled={busy} onClick={() => void load()}>
                    <Icon icon={RefreshCwIcon} className="size-4" aria-hidden="true" />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{text.refresh}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void downloadTemplate()}>
                    <Icon icon={Download01Icon} className="size-4" aria-hidden="true" />{text.downloadTemplate}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{text.templateHint}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void generateSimulated()}>
                    <Icon icon={FlaskConicalIcon} className="size-4" aria-hidden="true" />{text.simulate}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{text.simulatedHint}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button type="button" size="sm" disabled={busy} onClick={() => uploadRef.current?.click()}>
                    <Icon icon={Upload01Icon} className="size-4" aria-hidden="true" />{text.import}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{text.importHint}</TooltipContent>
            </Tooltip>
            <input ref={uploadRef} hidden type="file" accept=".xlsx,.xls,.csv" onChange={importFile} />
          </CardContent>
        </Card>

        {notice && <div className="flex shrink-0 items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300" role="status">
          <Icon icon={CheckmarkCircle02Icon} className="size-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>}

        <Card className="min-h-0 flex-1 gap-0 overflow-hidden py-0 shadow-none">
          <div className="h-full overflow-auto">
            <Table variant="sm">
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  <TableHead className="whitespace-nowrap">{text.materialNo}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.description}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.specification}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.category}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.unit}</TableHead>
                  <TableHead className="whitespace-nowrap text-right">{text.price}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.source}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.reference}</TableHead>
                  <TableHead className="whitespace-nowrap text-right">{text.characteristics}</TableHead>
                  <TableHead className="whitespace-nowrap">{text.updatedAt}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap font-medium">{entry.materialNo}</TableCell>
                    <TableCell className="max-w-[240px] truncate">{entry.description ?? '—'}</TableCell>
                    <TableCell className="max-w-[320px] truncate text-muted-foreground">{entry.specification ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{entry.categoryCode ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap">{entry.unit}</TableCell>
                    <TableCell className="whitespace-nowrap text-right font-mono tabular-nums">{entry.currency} {formatMoney(entry.unitPrice)}</TableCell>
                    <TableCell><Badge variant="outline">{sourceLabel(entry.sourceType)}</Badge></TableCell>
                    <TableCell className="max-w-[220px] truncate">{entry.referenceFileName ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{entry.characteristicCount}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(entry.updatedAt, props.locale)}</TableCell>
                  </TableRow>
                ))}
                {!entries.length && (
                  <TableRow><TableCell colSpan={10} className="h-56 text-center text-muted-foreground">{text.empty}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </Card>
      </div>
    </TooltipProvider>
  )
}

function readPriceLists(response: RemoteObject): PriceListRecord[] {
  return readTableItems(response).flatMap((item) => {
    const id = readString(item['id'])
    if (!id) return []
    return [{
      id,
      name: readString(item['name']) ?? id,
      currency: readString(item['currency']) ?? 'CNY',
      sourceType: readString(item['sourceType']) ?? 'manual',
      externalSystem: readString(item['externalSystem']),
      status: readString(item['status']) ?? 'active',
      entryCount: readNumber(item['entryCount']) ?? 0,
      updatedAt: readString(item['updatedAt'])
    }]
  })
}

function readPriceEntries(response: RemoteObject): PriceEntryRecord[] {
  return readTableItems(response).flatMap((item) => {
    const id = readString(item['id'])
    const materialNo = readString(item['materialNo'])
    const unitPrice = readNumber(item['unitPrice'])
    if (!id || !materialNo || unitPrice == null) return []
    return [{
      id,
      materialNo,
      description: readString(item['description']),
      specification: readString(item['specification']),
      categoryCode: readString(item['categoryCode']),
      unit: readString(item['unit']) ?? 'PC',
      currency: readString(item['currency']) ?? 'CNY',
      unitPrice,
      referenceFileName: readString(item['referenceFileName']),
      sourceType: readString(item['sourceType']) ?? 'manual',
      characteristicCount: readNumber(item['characteristicCount']) ?? 0,
      status: readString(item['status']) ?? 'active',
      updatedAt: readString(item['updatedAt'])
    }]
  })
}

function readActionData(response: RemoteObject): RemoteObject {
  const action = readObject(response['result']) ?? readObject(response['data']) ?? response
  return readObject(action['data']) ?? action
}

function readTableItems(response: RemoteObject): RemoteObject[] {
  const root = readObject(response['data']) ?? readObject(response['payload']) ?? response
  const meta = readObject(root['meta']) ?? root
  const table = readObject(meta['table']) ?? meta
  return Array.isArray(table['items']) ? table['items'].flatMap((item) => readObject(item) ? [readObject(item)!] : []) : []
}

function readActionFile(response: RemoteObject): RemoteObject | undefined {
  const root = readObject(response['result']) ?? readObject(response['data']) ?? response
  const data = readObject(root['data']) ?? root
  return readObject(data['file'])
}

function readObject(value: RemoteValue | undefined): RemoteObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}
function readString(value: RemoteValue | undefined): string | undefined { return typeof value === 'string' && value.trim() ? value : undefined }
function readNumber(value: RemoteValue | undefined): number | undefined { return typeof value === 'number' && Number.isFinite(value) ? value : undefined }
function formatMoney(value: number): string { return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 }) }
function formatDate(value: string | undefined, locale: DrawingMaterialLocale): string { return value ? formatRemoteDate(value, locale, { dateStyle: 'short', timeStyle: 'short' }) : '—' }
function errorMessage(reason: unknown): string { return reason instanceof Error ? reason.message : String(reason) }

import * as React from 'react'
import { Alert02Icon, CalculatorIcon, Loading02Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'

type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }

type CostingFieldKey =
  | 'taxRate'
  | 'scrapRate'
  | 'laborCost'
  | 'depreciationCost'
  | 'energyCost'
  | 'otherManufacturingCost'
  | 'salesCost'
  | 'targetGrossMarginRate'
type CostingForm = Record<CostingFieldKey, string>

const COSTING_MESSAGES = defineRemoteMessages({
  'en-US': {
    title: 'Provisional quotation setup',
    description: 'Review exact prices and the default highest-ranked recalled candidate, configure assumptions, and generate a live auditable quotation total.',
    currency: 'Currency', taxRate: 'Tax rate (%)', scrapRate: 'Scrap rate (%)', targetMargin: 'Target gross margin (%)',
    laborCost: 'Labor cost', depreciationCost: 'Depreciation cost', energyCost: 'Energy cost', otherManufacturingCost: 'Other manufacturing cost', salesCost: 'Sales cost',
    materialPrices: 'Quotation line prices', pricingGuidance: 'The highest-ranked candidate is used provisionally when exact pricing is unavailable. Price-condition mismatches are warnings; manual override is only needed when no numeric price record exists.',
    materialNo: 'Material no.', descriptionLabel: 'Fact / line', quantity: 'Quantity', matchStatus: 'Status', matchedPrice: 'Price-list unit price', priceSource: 'Price source', manualOverride: 'Manual override', effectivePrice: 'Effective unit price',
    pending: 'Provisional candidate', priced: 'Matched', unpriced: 'Candidate has no price', manual: 'Manual pricing', invalid: 'Invalid override',
    matching: 'Recalling candidates and loading price records…', previewFailed: 'Price preview failed. Try again or inspect the material and price data.', noPriceSource: 'Default candidate has no price record', enterManualPrice: 'Enter unit price',
    sourceManual: 'Manual price list', sourceExternal: 'External system', sourceSimulated: 'Simulation',
    cancel: 'Cancel', create: 'Generate provisional quotation', recalculate: 'Update live quotation', targetMarginInvalid: 'Target gross margin must be less than 100%.', nonNegativeInvalid: 'Enter valid non-negative numeric values.'
  },
  'zh-Hans': {
    title: '暂估报价配置',
    description: '核对精确价格和默认采用的最高排名相似物料暂估价，配置核算参数，并生成可实时汇总、可审计的报价。',
    currency: '币种', taxRate: '税率（%）', scrapRate: '损耗率（%）', targetMargin: '目标毛利率（%）',
    laborCost: '人工成本', depreciationCost: '折旧成本', energyCost: '能源成本', otherManufacturingCost: '其他制造成本', salesCost: '销售成本',
    materialPrices: '报价物料单价', pricingGuidance: '没有精确价格时默认采用召回排名第一的候选；价格条件不匹配只作风险提示，仅在候选完全无数值价格时需要手工覆盖。',
    materialNo: '物料号', descriptionLabel: '事实 / 行', quantity: '数量', matchStatus: '匹配状态', matchedPrice: '价格表单价', priceSource: '价格来源', manualOverride: '手工覆盖单价', effectivePrice: '最终采用单价',
    pending: '暂估候选', priced: '已匹配', unpriced: '候选无价格', manual: '手工定价', invalid: '覆盖值无效',
    matching: '正在召回候选并加载价格记录…', previewFailed: '价格预览失败，请重试或检查物料与价格数据。', noPriceSource: '默认候选无价格记录', enterManualPrice: '输入单价',
    sourceManual: '手工价格表', sourceExternal: '外部系统', sourceSimulated: '模拟价格',
    cancel: '取消', create: '生成暂估报价', recalculate: '更新实时报价', targetMarginInvalid: '目标毛利率必须小于 100%。', nonNegativeInvalid: '请输入有效的非负数值。'
  }
})

export function CostingSetupDialog({ open, onOpenChange, locale, costing, technical, busy, onPreview, onSave }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  locale: RemoteLocale
  costing?: JsonObject
  technical?: JsonObject
  busy: boolean
  onPreview: (input: JsonObject) => Promise<JsonObject>
  onSave: (input: JsonObject) => Promise<void>
}) {
  const t = createRemoteI18n(COSTING_MESSAGES, locale).messages
  const [currency, setCurrency] = React.useState('CNY')
  const [form, setForm] = React.useState<CostingForm>(emptyCostingForm)
  const [manualPrices, setManualPrices] = React.useState<Record<string, string>>({})
  const [preview, setPreview] = React.useState<JsonObject>()
  const [previewLoading, setPreviewLoading] = React.useState(false)
  const [previewError, setPreviewError] = React.useState('')
  const [validationError, setValidationError] = React.useState('')
  const previewSequence = React.useRef(0)
  const existingLines = arrayObjects(costing?.['lines'])
  const technicalMaterialLines = arrayObjects(technical?.['lines']).filter((line) =>
    stringValue(line['nodeType']) === 'material' && stringValue(line['status']) === 'active'
  )
  const previewLines = arrayObjects(preview?.['lines'])
  const materialLines = previewLines.length ? previewLines : technicalMaterialLines

  React.useEffect(() => {
    if (!open) return
    setValidationError('')
    setPreviewError('')
    setPreview(undefined)
    const assumptions = objectValue(costing?.['assumptions'])
    setCurrency(stringValue(assumptions?.['currency']) || 'CNY')
    setForm({
      taxRate: percentText(assumptions?.['taxRate']),
      scrapRate: percentText(assumptions?.['scrapRate']),
      laborCost: numberText(assumptions?.['laborCost']),
      depreciationCost: numberText(assumptions?.['depreciationCost']),
      energyCost: numberText(assumptions?.['energyCost']),
      otherManufacturingCost: numberText(assumptions?.['otherManufacturingCost']),
      salesCost: numberText(assumptions?.['salesCost']),
      targetGrossMarginRate: hasNumber(assumptions?.['targetGrossMarginRate']) ? percentText(assumptions?.['targetGrossMarginRate']) : ''
    })
    const prices: Record<string, string> = {}
    existingLines.forEach((line) => {
      const materialNo = stringValue(line['materialNo'])
      if (materialNo && stringValue(line['pricingStatus']) === 'manual' && hasNumber(line['unitPrice'])) {
        prices[materialNo] = String(numberValue(line['unitPrice']))
      }
    })
    setManualPrices(prices)
  }, [costing, open])

  React.useEffect(() => {
    if (!open || !currency.trim()) return
    const requestSequence = ++previewSequence.current
    const timer = window.setTimeout(() => {
      setPreviewLoading(true)
      setPreviewError('')
      void onPreview({ assumptionsJson: JSON.stringify({ currency: currency.trim().toUpperCase() }) })
        .then((result) => {
          if (previewSequence.current === requestSequence) setPreview(result)
        })
        .catch(() => {
          if (previewSequence.current === requestSequence) {
            setPreview(undefined)
            setPreviewError(t.previewFailed)
          }
        })
        .finally(() => {
          if (previewSequence.current === requestSequence) setPreviewLoading(false)
        })
    }, 180)
    return () => window.clearTimeout(timer)
  }, [currency, onPreview, open, t.previewFailed])

  const setField = (key: CostingFieldKey, value: string) => setForm((current) => ({ ...current, [key]: value }))
  const submit = async () => {
    setValidationError('')
    try {
      const targetMargin = form.targetGrossMarginRate.trim() ? nonNegative(form.targetGrossMarginRate) / 100 : undefined
      if (targetMargin !== undefined && targetMargin >= 1) throw new Error(t.targetMarginInvalid)
      const assumptions: JsonObject = {
        currency: currency.trim().toUpperCase(),
        taxRate: nonNegative(form.taxRate) / 100,
        scrapRate: nonNegative(form.scrapRate) / 100,
        laborCost: nonNegative(form.laborCost),
        depreciationCost: nonNegative(form.depreciationCost),
        energyCost: nonNegative(form.energyCost),
        otherManufacturingCost: nonNegative(form.otherManufacturingCost),
        salesCost: nonNegative(form.salesCost),
        targetGrossMarginRate: targetMargin
      }
      const prices: Record<string, number> = {}
      Object.entries(manualPrices).forEach(([materialNo, value]) => {
        if (value.trim()) prices[materialNo] = nonNegative(value)
      })
      await onSave({ assumptionsJson: JSON.stringify(assumptions), manualUnitPricesJson: JSON.stringify(prices) })
    } catch (cause) {
      const fallback = t.nonNegativeInvalid
      const message = cause instanceof Error && !cause.message.startsWith('Value ') ? cause.message : fallback
      setValidationError(message)
    }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="qq-costing-dialog">
      <DialogHeader>
        <DialogTitle>{t.title}</DialogTitle>
        <DialogDescription>{t.description}</DialogDescription>
      </DialogHeader>
      {validationError && <div className="qq-alert" role="alert"><Icon icon={Alert02Icon} size={15}/>{validationError}</div>}
      <div className="qq-costing-dialog-scroll">
        <div className="qq-costing-fields">
          <CostingInput label={t.currency} value={currency} inputType="text" onChange={setCurrency}/>
          <CostingInput label={t.taxRate} value={form.taxRate} onChange={(value) => setField('taxRate', value)}/>
          <CostingInput label={t.scrapRate} value={form.scrapRate} onChange={(value) => setField('scrapRate', value)}/>
          <CostingInput label={t.targetMargin} value={form.targetGrossMarginRate} onChange={(value) => setField('targetGrossMarginRate', value)}/>
          <CostingInput label={t.laborCost} value={form.laborCost} onChange={(value) => setField('laborCost', value)}/>
          <CostingInput label={t.depreciationCost} value={form.depreciationCost} onChange={(value) => setField('depreciationCost', value)}/>
          <CostingInput label={t.energyCost} value={form.energyCost} onChange={(value) => setField('energyCost', value)}/>
          <CostingInput label={t.otherManufacturingCost} value={form.otherManufacturingCost} onChange={(value) => setField('otherManufacturingCost', value)}/>
          <CostingInput label={t.salesCost} value={form.salesCost} onChange={(value) => setField('salesCost', value)}/>
        </div>
        <div className="qq-costing-price-head">
          <div><strong>{t.materialPrices}</strong><p>{t.pricingGuidance}</p></div>
          <div className="qq-price-preview-state" aria-live="polite">
            {previewLoading && <><Icon icon={Loading02Icon} className="qq-spin" size={14}/><span>{t.matching}</span></>}
            {!previewLoading && previewError && <span className="qq-price-preview-error">{previewError}</span>}
            <Badge variant="outline">{materialLines.length}</Badge>
          </div>
        </div>
        <Table variant="sm" className="qq-table qq-costing-price-table">
          <TableHeader><TableRow>
            <TableHead>{t.materialNo}</TableHead>
            <TableHead>{t.descriptionLabel}</TableHead>
            <TableHead>{t.quantity}</TableHead>
            <TableHead>{t.matchStatus}</TableHead>
            <TableHead>{t.matchedPrice}</TableHead>
            <TableHead>{t.priceSource}</TableHead>
            <TableHead>{t.manualOverride}</TableHead>
            <TableHead>{t.effectivePrice}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{materialLines.map((line, index) => {
            const materialNo = stringValue(line['materialNo'])
            const manualText = manualPrices[materialNo] ?? ''
            const manualPrice = parseOptionalNonNegative(manualText)
            const matchedPrice = hasNumber(line['matchedUnitPrice']) ? numberValue(line['matchedUnitPrice']) : undefined
            const previewPrice = hasNumber(line['effectiveUnitPrice']) ? numberValue(line['effectiveUnitPrice']) : matchedPrice
            const effectivePrice = manualText.trim() ? manualPrice : previewPrice
            const status = manualText.trim()
              ? manualPrice === undefined ? 'invalid' : 'manual'
              : previewLoading || !preview ? 'pending' : stringValue(line['pricingStatus']) || 'unpriced'
            const priceListName = stringValue(line['priceListName'])
            const sourceType = stringValue(line['priceSourceType'])
            return <TableRow key={stringValue(line['technicalBomLineId']) || stringValue(line['id']) || `${materialNo}-${index}`}>
              <TableCell className="font-medium qq-price-material">{materialNo || '—'}</TableCell>
              <TableCell className="qq-price-description">{stringValue(line['description'])}</TableCell>
              <TableCell className="qq-price-quantity">{numberValue(line['quantity'])} {stringValue(line['unit'])}</TableCell>
              <TableCell><PricingStatusBadge status={status} labels={t}/></TableCell>
              <TableCell className="qq-price-number">{formatPrice(matchedPrice, currency, locale)}</TableCell>
              <TableCell className="qq-price-source">{priceListName ? <><strong>{priceListName}</strong>{sourceType && <span>{priceSourceLabel(sourceType, t)}</span>}</> : <span className="qq-muted">{t.noPriceSource}</span>}</TableCell>
              <TableCell><Input aria-label={`${t.manualOverride}: ${materialNo}`} className="h-8 qq-price-input" type="number" min="0" step="any" disabled={!materialNo} value={manualText} placeholder={t.enterManualPrice} onChange={(event) => setManualPrices((current) => ({ ...current, [materialNo]: event.target.value }))}/></TableCell>
              <TableCell className="qq-price-number qq-effective-price">{formatPrice(effectivePrice, currency, locale)}</TableCell>
            </TableRow>
          })}</TableBody>
        </Table>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button>
        <Button disabled={busy || previewLoading || Boolean(previewError) || !currency.trim() || !materialLines.length} onClick={() => void submit()}><Icon icon={CalculatorIcon} size={15}/>{costing ? t.recalculate : t.create}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}

function CostingInput({ label, value, inputType = 'number', onChange }: {
  label: string
  value: string
  inputType?: 'text' | 'number'
  onChange: (value: string) => void
}) {
  const id = React.useId()
  return <div className="qq-field"><Label htmlFor={id}>{label}</Label><Input id={id} type={inputType} min={inputType === 'number' ? '0' : undefined} step={inputType === 'number' ? 'any' : undefined} value={value} onChange={(event) => onChange(event.target.value)}/></div>
}

interface PricingStatusLabels {
  priced: string
  manual: string
  unpriced: string
  invalid: string
  pending: string
}

interface PriceSourceLabels {
  sourceManual: string
  sourceExternal: string
  sourceSimulated: string
}

function PricingStatusBadge({ status, labels }: { status: string; labels: PricingStatusLabels }) {
  const variant = status === 'unpriced' || status === 'invalid' ? 'destructive' : status === 'priced' || status === 'manual' ? 'default' : 'outline'
  const label = status === 'priced' ? labels.priced : status === 'manual' ? labels.manual : status === 'unpriced' ? labels.unpriced : status === 'invalid' ? labels.invalid : labels.pending
  return <Badge variant={variant}>{label}</Badge>
}

function priceSourceLabel(sourceType: string, labels: PriceSourceLabels): string {
  if (sourceType === 'manual') return labels.sourceManual
  if (sourceType === 'external') return labels.sourceExternal
  if (sourceType === 'simulated') return labels.sourceSimulated
  return sourceType
}

const emptyCostingForm: CostingForm = {
  taxRate: '0',
  scrapRate: '0',
  laborCost: '0',
  depreciationCost: '0',
  energyCost: '0',
  otherManufacturingCost: '0',
  salesCost: '0',
  targetGrossMarginRate: ''
}

function isObject(value: JsonValue | undefined): value is JsonObject { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
function hasNumber(value: JsonValue | undefined): value is number { return typeof value === 'number' && Number.isFinite(value) }
function numberText(value: JsonValue | undefined): string { return hasNumber(value) ? String(value) : '0' }
function percentText(value: JsonValue | undefined): string { return hasNumber(value) ? String(value * 100) : '0' }
function nonNegative(value: string): number {
  const parsed = Number(value || 0)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error('Value must be a non-negative number')
  return parsed
}
function parseOptionalNonNegative(value: string): number | undefined {
  if (!value.trim()) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}
function formatPrice(value: number | undefined, currency: string, locale: RemoteLocale): string {
  if (value === undefined) return '—'
  return `${currency.trim().toUpperCase()} ${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(value)}`
}

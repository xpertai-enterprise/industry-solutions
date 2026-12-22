import * as React from 'react'
import {
  AlertCircleIcon,
  Delete02Icon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  RotateCcwIcon,
  SaveIcon,
  Search01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@xpert-ai/shadcn-ui'
import { InvoiceWorkbook } from './invoice-workbook'
import type { Invoice, Locale } from './types'
import { money, StatusBadge } from './ui-helpers'

type Draft = {
  id: string
  baseRevision: number
  materialGroup: string
  invoiceUser: string
  incomeType: string
}

export function DetailsView(props: {
  batchId: string
  locale: Locale
  invoices: Invoice[]
  busy: boolean
  onSave: (changes: Draft[]) => Promise<boolean>
  onOpenException: (invoiceId: string) => void
}) {
  const zh = props.locale === 'zh-Hans'
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [selectedId, setSelectedId] = React.useState('')
  const [inspectorOpen, setInspectorOpen] = React.useState(true)
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({})
  const [history, setHistory] = React.useState<Array<Record<string, Draft>>>([])

  const filtered = React.useMemo(() => props.invoices.filter((row) => {
    if (status !== 'all' && row.status !== status) return false
    if (!search.trim()) return true
    return `${row.invoiceNo} ${row.customerCode ?? ''} ${row.customerName ?? ''} ${row.materialCode ?? ''}`
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  }), [props.invoices, search, status])

  React.useEffect(() => {
    if (selectedId && props.invoices.some((row) => row.id === selectedId)) return
    setSelectedId(props.invoices[0]?.id ?? '')
  }, [props.invoices, selectedId])

  const selected = props.invoices.find((row) => row.id === selectedId)
  const selectedDraft = selected ? drafts[selected.id] ?? fromInvoice(selected) : undefined
  const updateDraft = (field: 'materialGroup' | 'invoiceUser' | 'incomeType', value: string) => {
    if (!selected || !selectedDraft) return
    setHistory((items) => [...items.slice(-19), drafts])
    setDrafts((current) => ({
      ...current,
      [selected.id]: { ...selectedDraft, [field]: value }
    }))
  }
  const save = async () => {
    if (!Object.keys(drafts).length) return
    if (await props.onSave(Object.values(drafts))) {
      setDrafts({})
      setHistory([])
    }
  }
  const undo = () => {
    const previous = history[history.length - 1]
    if (!previous) return
    setDrafts(previous)
    setHistory((items) => items.slice(0, -1))
  }

  return (
    <div className="sr-stack sr-details-studio">
      <Card className="sr-studio-card">
        <CardHeader className="sr-card-header sr-details-toolbar sr-studio-commandbar">
          <div className="sr-studio-heading">
            <CardTitle>{zh ? '发票明细' : 'Invoice details'}</CardTitle>
            <p>{zh ? `${filtered.length} 条业务明细 · 选择记录后在右侧补全受控字段` : `${filtered.length} business rows · select a record to complete governed fields`}</p>
          </div>
          <div className="sr-toolbar-actions">
            <Button
              variant="outline"
              size="sm"
              aria-controls="sr-field-inspector"
              aria-expanded={inspectorOpen}
              onClick={() => setInspectorOpen((open) => !open)}
            >
              {inspectorOpen ? <Icon icon={PanelRightCloseIcon} /> : <Icon icon={PanelRightOpenIcon} />}
              {zh ? (inspectorOpen ? '收起检查器' : '显示检查器') : (inspectorOpen ? 'Hide inspector' : 'Show inspector')}
            </Button>
            <Button variant="outline" size="sm" disabled={!history.length || props.busy} onClick={undo}><Icon icon={RotateCcwIcon} />{zh ? '撤销' : 'Undo'}</Button>
            <Button variant="outline" size="sm" disabled={!Object.keys(drafts).length || props.busy} onClick={() => { setDrafts({}); setHistory([]) }}><Icon icon={Delete02Icon} />{zh ? '放弃' : 'Discard'}</Button>
            <Button size="sm" disabled={!Object.keys(drafts).length || props.busy} onClick={() => void save()}><Icon icon={SaveIcon} />{zh ? `保存草稿 (${Object.keys(drafts).length})` : `Save drafts (${Object.keys(drafts).length})`}</Button>
          </div>
        </CardHeader>
        <CardContent className="sr-studio-body">
          <div className="sr-filter-row sr-studio-filterbar">
            <div className="sr-search"><Icon icon={Search01Icon} /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={zh ? '搜索发票、客户或物料' : 'Search invoice, customer or material'} /></div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="sr-filter-select" size="sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{zh ? '全部状态' : 'All statuses'}</SelectItem>
                <SelectItem value="matched">{zh ? '已匹配' : 'Matched'}</SelectItem>
                <SelectItem value="difference">{zh ? '有差异' : 'Difference'}</SelectItem>
                <SelectItem value="missing">{zh ? '缺票' : 'Missing'}</SelectItem>
                <SelectItem value="mapping">{zh ? '待映射' : 'Mapping'}</SelectItem>
              </SelectContent>
            </Select>
            <span className="sr-result-count">{filtered.length} {zh ? '行' : 'rows'}</span>
          </div>
          <div className={`sr-details-layout sr-studio-workspace${inspectorOpen ? '' : ' sr-inspector-collapsed'}`}>
            <div className="sr-univer-shell">
              <InvoiceWorkbook batchId={props.batchId} invoices={filtered} locale={props.locale} />
            </div>
            {inspectorOpen && <aside id="sr-field-inspector" className="sr-governed-panel sr-studio-inspector">
              <div className="sr-inspector-heading">
                <h3>{zh ? '字段检查器' : 'Field inspector'}</h3>
                <p>{zh ? '修改仅形成草稿，不回写 SAP' : 'Changes stay in draft and do not write back to SAP'}</p>
              </div>
              <Label>{zh ? '选择发票' : 'Invoice'}</Label>
              <Select value={selectedId} onValueChange={setSelectedId}>
                <SelectTrigger size="sm"><SelectValue placeholder={zh ? '选择发票' : 'Select invoice'} /></SelectTrigger>
                <SelectContent>
                  {props.invoices.map((row) => <SelectItem key={row.id} value={row.id}>{row.invoiceNo} · {row.customerName ?? row.customerCode}</SelectItem>)}
                </SelectContent>
              </Select>
              {selected && selectedDraft ? (
                <>
                  <div className="sr-selected-summary">
                    <div><span>{selected.customerName ?? selected.customerCode ?? '—'}</span><strong>{money(selected.grossAmount, props.locale)}</strong></div>
                    <StatusBadge status={selected.status} locale={props.locale} />
                  </div>
                  <Label>{zh ? '物料组' : 'Material group'}</Label>
                  <Input value={selectedDraft.materialGroup} onChange={(event) => updateDraft('materialGroup', event.target.value)} />
                  <Label>{zh ? '开票用户' : 'Invoice user'}</Label>
                  <Input value={selectedDraft.invoiceUser} onChange={(event) => updateDraft('invoiceUser', event.target.value)} />
                  <Label>{zh ? '收入类型' : 'Income type'}</Label>
                  <Input value={selectedDraft.incomeType} onChange={(event) => updateDraft('incomeType', event.target.value)} />
                  {selected.status !== 'matched' && (
                    <Button variant="outline" size="sm" onClick={() => props.onOpenException(selected.id)}>
                      <Icon icon={AlertCircleIcon} />{zh ? '打开关联异常' : 'Open related exception'}
                    </Button>
                  )}
                </>
              ) : <p className="sr-quiet">{zh ? '暂无发票明细' : 'No invoice detail'}</p>}
            </aside>}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function fromInvoice(invoice: Invoice): Draft {
  return {
    id: invoice.id,
    baseRevision: invoice.rowVersion,
    materialGroup: invoice.materialGroup ?? '',
    invoiceUser: invoice.invoiceUser ?? '',
    incomeType: invoice.incomeType ?? ''
  }
}

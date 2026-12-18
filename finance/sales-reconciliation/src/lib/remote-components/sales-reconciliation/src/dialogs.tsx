import * as React from 'react'
import { CheckmarkCircle02Icon, FileSpreadsheetIcon, Upload01Icon } from '@hugeicons/core-free-icons'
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
  Label
} from '@xpert-ai/shadcn-ui'
import { booleanValue, stringValue } from './bridge'
import type { JsonObject, Locale, SourceRole } from './types'

export function CreateBatchDialog(props: {
  locale: Locale
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (input: { companyCode: string; companyName: string; fiscalYear: number; period: number }) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const today = new Date()
  const [companyCode, setCompanyCode] = React.useState('DEMO')
  const [companyName, setCompanyName] = React.useState('示例汽车系统有限公司')
  const [fiscalYear, setFiscalYear] = React.useState(String(today.getFullYear()))
  const [period, setPeriod] = React.useState(String(today.getMonth() + 1))
  const create = async () => {
    if (await props.onCreate({
      companyCode,
      companyName,
      fiscalYear: Number(fiscalYear),
      period: Number(period)
    })) props.onOpenChange(false)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{zh ? '新建销售对账批次' : 'Create reconciliation batch'}</DialogTitle>
          <DialogDescription>{zh ? '同一公司与期间只保留一个可编辑修订；已封账批次会创建新修订。' : 'One mutable revision per company and period.'}</DialogDescription>
        </DialogHeader>
        <div className="sr-form-grid">
          <div><Label>{zh ? '公司编码' : 'Company code'}</Label><Input value={companyCode} onChange={(event) => setCompanyCode(event.target.value)} /></div>
          <div><Label>{zh ? '公司名称' : 'Company name'}</Label><Input value={companyName} onChange={(event) => setCompanyName(event.target.value)} /></div>
          <div><Label>{zh ? '会计年度' : 'Fiscal year'}</Label><Input type="number" value={fiscalYear} onChange={(event) => setFiscalYear(event.target.value)} /></div>
          <div><Label>{zh ? '期间' : 'Period'}</Label><Input type="number" min="1" max="12" value={period} onChange={(event) => setPeriod(event.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => props.onOpenChange(false)}>{zh ? '取消' : 'Cancel'}</Button>
          <Button size="sm" disabled={props.busy || !companyCode.trim() || !companyName.trim()} onClick={() => void create()}>{zh ? '创建批次' : 'Create batch'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ImportDialog(props: {
  locale: Locale
  open: boolean
  busy: boolean
  readiness: Record<string, JsonObject>
  onOpenChange: (open: boolean) => void
  onImport: (role: SourceRole, file: File) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const [files, setFiles] = React.useState<Partial<Record<SourceRole, File>>>({})
  const [current, setCurrent] = React.useState<SourceRole | undefined>()
  const importAll = async () => {
    for (const role of SOURCE_ROLES.map((item) => item.key)) {
      const file = files[role]
      if (!file) continue
      setCurrent(role)
      if (!await props.onImport(role, file)) {
        setCurrent(undefined)
        return
      }
      setFiles((existing) => {
        const next = { ...existing }
        delete next[role]
        return next
      })
    }
    setCurrent(undefined)
    props.onOpenChange(false)
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sr-import-dialog">
        <DialogHeader>
          <DialogTitle>{zh ? '导入对账源文件' : 'Import reconciliation sources'}</DialogTitle>
          <DialogDescription>{zh ? '支持 .xlsx；再次导入同一角色会替换当前未封账批次中的数据。' : 'Upload .xlsx files; re-import replaces that source in the mutable batch.'}</DialogDescription>
        </DialogHeader>
        <div className="sr-import-grid">
          {SOURCE_ROLES.map((item) => {
            const readiness = props.readiness[item.key] ?? {}
            const ready = booleanValue(readiness['ready'])
            const selected = files[item.key]
            return (
              <label key={item.key} className={`sr-import-card ${selected ? 'selected' : ''}`}>
                <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) setFiles((currentFiles) => ({ ...currentFiles, [item.key]: file }))
                }} />
                <span className="sr-import-icon">{ready ? <Icon icon={CheckmarkCircle02Icon} /> : <Icon icon={FileSpreadsheetIcon} />}</span>
                <div><strong>{zh ? item.zh : item.en}</strong><small>{selected?.name || stringValue(readiness['fileName']) || (zh ? '选择工作簿' : 'Choose workbook')}</small></div>
                <span>{selected ? (zh ? '待导入' : 'Pending') : ready ? (zh ? '已就绪' : 'Ready') : <Icon icon={Upload01Icon} />}</span>
              </label>
            )
          })}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => props.onOpenChange(false)}>{zh ? '取消' : 'Cancel'}</Button>
          <Button size="sm" disabled={props.busy || !Object.keys(files).length} onClick={() => void importAll()}>
            <Icon icon={Upload01Icon} />{current ? (zh ? `正在导入 ${sourceName(current, true)}…` : `Importing ${sourceName(current, false)}…`) : (zh ? `导入 ${Object.keys(files).length} 个文件` : `Import ${Object.keys(files).length} files`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ExportDialog(props: {
  locale: Locale
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onExport: (selection: Record<'details' | 'customers' | 'exceptions' | 'audit', boolean>) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const [selection, setSelection] = React.useState({
    details: true,
    customers: true,
    exceptions: true,
    audit: true
  })
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{zh ? '导出对账结果' : 'Export reconciliation result'}</DialogTitle>
          <DialogDescription>{zh ? '生成受控 Workspace Excel 文件，可按需选择工作表。' : 'Generate a governed Workspace Excel file with selected sheets.'}</DialogDescription>
        </DialogHeader>
        <div className="sr-export-options">
          {EXPORT_SHEETS.map((item) => (
            <label key={item.key}>
              <Checkbox checked={selection[item.key]} onCheckedChange={(checked) => setSelection((current) => ({ ...current, [item.key]: checked === true }))} />
              <span><strong>{zh ? item.zh : item.en}</strong><small>{zh ? item.zhHint : item.enHint}</small></span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => props.onOpenChange(false)}>{zh ? '取消' : 'Cancel'}</Button>
          <Button size="sm" disabled={props.busy || !Object.values(selection).some(Boolean)} onClick={() => void props.onExport(selection)}>{zh ? '生成并下载' : 'Generate and download'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const SOURCE_ROLES: Array<{ key: SourceRole; zh: string; en: string }> = [
  { key: 'golden_tax', zh: '金税发票明细样例', en: 'Golden Tax invoices' },
  { key: 'sap_invoice', zh: 'SAP 销售发票', en: 'SAP invoices' },
  { key: 'customer_master', zh: '客户主数据样例', en: 'Customer master' },
  { key: 'material_master', zh: '物料/开票用户主数据', en: 'Material / invoice user master' }
]

const EXPORT_SHEETS = [
  { key: 'details' as const, zh: '发票明细', en: 'Invoice details', zhHint: '含匹配、差异与受控字段', enHint: 'Match, differences and governed fields' },
  { key: 'customers' as const, zh: '客户汇总', en: 'Customer summary', zhHint: '按客户聚合 SAP 与金税金额', enHint: 'SAP and Golden Tax by customer' },
  { key: 'exceptions' as const, zh: '异常复核', en: 'Exception review', zhHint: '证据、建议和人工处理决定', enHint: 'Evidence, suggestions and decisions' },
  { key: 'audit' as const, zh: '审计轨迹', en: 'Audit trail', zhHint: '导入、运行、复核、封账和导出', enHint: 'Imports, runs, reviews, seal and exports' }
]

function sourceName(role: SourceRole, zh: boolean) {
  const source = SOURCE_ROLES.find((item) => item.key === role)
  return source ? (zh ? source.zh : source.en) : role
}

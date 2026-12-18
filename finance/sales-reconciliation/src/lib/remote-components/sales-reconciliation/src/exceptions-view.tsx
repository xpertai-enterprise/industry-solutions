import * as React from 'react'
import { BotIcon, Search01Icon, ShieldCheckIcon } from '@hugeicons/core-free-icons'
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
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea
} from '@xpert-ai/shadcn-ui'
import type { ExceptionCase, Locale } from './types'
import { EmptyState, SeverityBadge, StatusBadge } from './ui-helpers'

export function ExceptionsView(props: {
  locale: Locale
  exceptions: ExceptionCase[]
  selectedId?: string
  busy: boolean
  onSelect: (id: string) => void
  onSubmit: (input: {
    exceptionId: string
    decision: 'supplement' | 'carryover' | 'adjustment'
    ownerId: string
    reviewNote: string
  }) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const [search, setSearch] = React.useState('')
  const [severity, setSeverity] = React.useState('all')
  const [status, setStatus] = React.useState('open')
  const selected = props.exceptions.find((item) => item.id === props.selectedId)
    ?? props.exceptions.find((item) => item.status === 'open')
    ?? props.exceptions[0]
  const [decision, setDecision] = React.useState<'supplement' | 'carryover' | 'adjustment'>('supplement')
  const [ownerId, setOwnerId] = React.useState('')
  const [reviewNote, setReviewNote] = React.useState('')
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  React.useEffect(() => {
    if (!selected) return
    props.onSelect(selected.id)
    setDecision(selected.decision === 'carryover' || selected.decision === 'adjustment' ? selected.decision : 'supplement')
    setOwnerId(selected.ownerId ?? '')
    setReviewNote(selected.reviewNote ?? '')
  }, [selected?.id])

  const filtered = props.exceptions.filter((item) => {
    if (severity !== 'all' && item.severity !== severity) return false
    if (status !== 'all' && item.status !== status) return false
    if (!search.trim()) return true
    return `${item.title} ${item.reason} ${item.type}`.toLowerCase().includes(search.toLowerCase())
  })
  const submit = async () => {
    if (!selected || !reviewNote.trim()) return
    if (await props.onSubmit({ exceptionId: selected.id, decision, ownerId, reviewNote })) {
      setConfirmOpen(false)
    }
  }

  return (
    <div className="sr-exception-layout">
      <Card className="sr-exception-list">
        <CardContent>
          <div className="sr-filter-row">
            <div className="sr-search"><Icon icon={Search01Icon} /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={zh ? '搜索异常' : 'Search cases'} /></div>
            <Select value={severity} onValueChange={setSeverity}><SelectTrigger size="sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{zh ? '全部风险' : 'All severity'}</SelectItem><SelectItem value="high">{zh ? '高风险' : 'High'}</SelectItem><SelectItem value="medium">{zh ? '中风险' : 'Medium'}</SelectItem><SelectItem value="low">{zh ? '低风险' : 'Low'}</SelectItem></SelectContent></Select>
            <Select value={status} onValueChange={setStatus}><SelectTrigger size="sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{zh ? '全部状态' : 'All status'}</SelectItem><SelectItem value="open">{zh ? '待处理' : 'Open'}</SelectItem><SelectItem value="resolved">{zh ? '已解决' : 'Resolved'}</SelectItem></SelectContent></Select>
          </div>
          <div className="sr-case-list">
            {filtered.map((item) => (
              <button key={item.id} className={selected?.id === item.id ? 'active' : ''} onClick={() => props.onSelect(item.id)}>
                <div><SeverityBadge severity={item.severity} locale={props.locale} /><StatusBadge status={item.status} locale={props.locale} /></div>
                <strong>{item.title}</strong>
                <p>{item.reason}</p>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="sr-exception-detail">
        <CardContent>
          {selected ? (
            <div className="sr-stack">
              <div className="sr-detail-heading">
                <div><SeverityBadge severity={selected.severity} locale={props.locale} /><StatusBadge status={selected.status} locale={props.locale} /></div>
                <h2>{selected.title}</h2>
                <p>{selected.reason}</p>
              </div>
              <section>
                <h3>{zh ? '对比证据' : 'Comparison evidence'}</h3>
                <dl className="sr-evidence-grid">
                  {Object.entries(selected.evidence).map(([key, value]) => (
                    <div key={key}><dt>{key}</dt><dd>{renderValue(value)}</dd></div>
                  ))}
                </dl>
              </section>
              <section className="sr-ai-suggestion">
                <Icon icon={BotIcon} />
                <div><strong>{zh ? 'AI 处理建议' : 'AI suggestion'}</strong><p>{selected.aiSuggestion}</p></div>
              </section>
              <section className="sr-review-form">
                <h3>{zh ? '人工复核决定' : 'Human review decision'}</h3>
                <Label>{zh ? '处理方式' : 'Decision'}</Label>
                <Select value={decision} onValueChange={(value) => setDecision(value as typeof decision)} disabled={selected.status === 'resolved'}>
                  <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="supplement">{zh ? '补票' : 'Supplement invoice'}</SelectItem>
                    <SelectItem value="carryover">{zh ? '跨期处理' : 'Carry over'}</SelectItem>
                    <SelectItem value="adjustment">{zh ? '生成调整草稿' : 'Adjustment draft'}</SelectItem>
                  </SelectContent>
                </Select>
                <Label>{zh ? '负责人' : 'Owner'}</Label>
                <Input value={ownerId} onChange={(event) => setOwnerId(event.target.value)} disabled={selected.status === 'resolved'} placeholder={zh ? '可选，默认当前用户' : 'Optional; defaults to current user'} />
                <Label>{zh ? '复核备注' : 'Review note'}</Label>
                <Textarea value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} disabled={selected.status === 'resolved'} placeholder={zh ? '填写证据结论与处理依据' : 'Evidence-backed rationale'} />
                {selected.status !== 'resolved' && <Button size="sm" disabled={!reviewNote.trim() || props.busy} onClick={() => setConfirmOpen(true)}><Icon icon={ShieldCheckIcon} />{zh ? '提交复核' : 'Submit review'}</Button>}
              </section>
              <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{zh ? '确认提交异常复核？' : 'Submit exception review?'}</AlertDialogTitle>
                    <AlertDialogDescription>{zh ? '该决定会进入永久审计轨迹，并影响批次封账条件。' : 'This decision enters the permanent audit trail and changes seal eligibility.'}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="h-8 px-3 text-base">{zh ? '取消' : 'Cancel'}</AlertDialogCancel>
                    <AlertDialogAction className="h-8 px-3 text-base" onClick={() => void submit()}>{zh ? '确认提交' : 'Submit'}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          ) : <EmptyState title={zh ? '暂无异常' : 'No exceptions'} description={zh ? '当前筛选条件下没有异常记录。' : 'No cases match the current filters.'} />}
        </CardContent>
      </Card>
    </div>
  )
}

function renderValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return `${value}`
}

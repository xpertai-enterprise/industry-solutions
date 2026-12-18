import * as React from 'react'
import { Add01Icon, Edit03Icon, Search01Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea
} from '@xpert-ai/shadcn-ui'
import type { JsonObject, Locale, Rule } from './types'
import { StatusBadge } from './ui-helpers'

export type RuleInput = {
  ruleCode: string
  name: string
  ruleType: 'matching' | 'enrichment' | 'exception'
  status: 'active' | 'paused' | 'draft'
  priority: number
  effectiveFrom?: string
  effectiveTo?: string
  conditionJson: JsonObject
  actionJson: JsonObject
  description?: string
}

export function RulesView(props: {
  locale: Locale
  rules: Rule[]
  busy: boolean
  onSave: (input: RuleInput) => Promise<boolean>
  onToggle: (rule: Rule, active: boolean) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const [search, setSearch] = React.useState('')
  const [selectedId, setSelectedId] = React.useState('')
  const [editRule, setEditRule] = React.useState<Rule | null | undefined>(undefined)
  const rows = props.rules.filter((rule) =>
    !search.trim() || `${rule.ruleCode} ${rule.name} ${rule.description ?? ''}`.toLowerCase().includes(search.toLowerCase())
  )
  const selected = rows.find((rule) => rule.id === selectedId) ?? rows[0]
  React.useEffect(() => {
    if (selected && selected.id !== selectedId) setSelectedId(selected.id)
  }, [selected?.id])

  return (
    <div className="sr-rule-layout">
      <Card className="sr-rule-list">
        <CardContent>
          <div className="sr-filter-row">
            <div className="sr-search"><Icon icon={Search01Icon} /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={zh ? '搜索规则' : 'Search rules'} /></div>
            <Button size="sm" onClick={() => setEditRule(null)}><Icon icon={Add01Icon} />{zh ? '新建规则' : 'New rule'}</Button>
          </div>
          <div className="sr-rule-rows">
            {rows.map((rule) => (
              <button key={rule.id} className={selected?.id === rule.id ? 'active' : ''} onClick={() => setSelectedId(rule.id)}>
                <div><strong>{rule.name}</strong><StatusBadge status={rule.status} locale={props.locale} /></div>
                <small>{rule.ruleCode} · v{rule.version} · P{rule.priority}</small>
                <p>{rule.description || (zh ? '暂无说明' : 'No description')}</p>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card className="sr-rule-detail">
        <CardContent>
          {selected && (
            <div className="sr-stack">
              <div className="sr-detail-heading">
                <div><StatusBadge status={selected.status} locale={props.locale} /><span className="sr-rule-type">{ruleTypeLabel(selected.ruleType, zh)}</span></div>
                <h2>{selected.name}</h2>
                <p>{selected.description}</p>
              </div>
              <dl className="sr-rule-meta">
                <div><dt>{zh ? '规则编码' : 'Rule code'}</dt><dd>{selected.ruleCode}</dd></div>
                <div><dt>{zh ? '版本' : 'Version'}</dt><dd>v{selected.version}</dd></div>
                <div><dt>{zh ? '优先级' : 'Priority'}</dt><dd>{selected.priority}</dd></div>
                <div><dt>{zh ? '生效期间' : 'Effective period'}</dt><dd>{selected.effectiveFrom || '—'} ~ {selected.effectiveTo || '—'}</dd></div>
              </dl>
              <section>
                <h3>{zh ? '条件' : 'Condition'}</h3>
                <pre>{JSON.stringify(selected.conditionJson, null, 2)}</pre>
              </section>
              <section>
                <h3>{zh ? '动作' : 'Action'}</h3>
                <pre>{JSON.stringify(selected.actionJson, null, 2)}</pre>
              </section>
              <div className="sr-rule-actions">
                <div><Switch checked={selected.status === 'active'} disabled={props.busy} onCheckedChange={(checked) => void props.onToggle(selected, checked)} /><span>{selected.status === 'active' ? (zh ? '规则已启用' : 'Rule active') : (zh ? '规则未启用' : 'Rule inactive')}</span></div>
                <Button variant="outline" size="sm" onClick={() => setEditRule(selected)}><Icon icon={Edit03Icon} />{zh ? '创建新版本' : 'Create version'}</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <RuleDialog locale={props.locale} source={editRule} open={editRule !== undefined} busy={props.busy} onOpenChange={(open) => { if (!open) setEditRule(undefined) }} onSave={async (input) => {
        if (await props.onSave(input)) {
          setEditRule(undefined)
          return true
        }
        return false
      }} />
    </div>
  )
}

function RuleDialog(props: {
  locale: Locale
  source: Rule | null | undefined
  open: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onSave: (input: RuleInput) => Promise<boolean>
}) {
  const zh = props.locale === 'zh-Hans'
  const [ruleCode, setRuleCode] = React.useState('')
  const [name, setName] = React.useState('')
  const [ruleType, setRuleType] = React.useState<RuleInput['ruleType']>('matching')
  const [status, setStatus] = React.useState<RuleInput['status']>('draft')
  const [priority, setPriority] = React.useState('100')
  const [effectiveFrom, setEffectiveFrom] = React.useState('')
  const [effectiveTo, setEffectiveTo] = React.useState('')
  const [conditionJson, setConditionJson] = React.useState('{}')
  const [actionJson, setActionJson] = React.useState('{}')
  const [description, setDescription] = React.useState('')
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    const source = props.source
    setRuleCode(source?.ruleCode ?? '')
    setName(source?.name ?? '')
    setRuleType(source?.ruleType ?? 'matching')
    setStatus(source?.status ?? 'draft')
    setPriority(String(source?.priority ?? 100))
    setEffectiveFrom(source?.effectiveFrom ?? '')
    setEffectiveTo(source?.effectiveTo ?? '')
    setConditionJson(JSON.stringify(source?.conditionJson ?? {}, null, 2))
    setActionJson(JSON.stringify(source?.actionJson ?? {}, null, 2))
    setDescription(source?.description ?? '')
    setError('')
  }, [props.source, props.open])

  const save = async () => {
    try {
      const condition = parseObject(conditionJson)
      const action = parseObject(actionJson)
      if (!ruleCode.trim() || !name.trim()) throw new Error(zh ? '规则编码和名称必填' : 'Rule code and name are required')
      await props.onSave({
        ruleCode: ruleCode.trim().toUpperCase(),
        name: name.trim(),
        ruleType,
        status,
        priority: Number(priority),
        effectiveFrom: effectiveFrom || undefined,
        effectiveTo: effectiveTo || undefined,
        conditionJson: condition,
        actionJson: action,
        description: description.trim() || undefined
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="sr-rule-dialog">
        <DialogHeader>
          <DialogTitle>{props.source ? (zh ? '创建规则新版本' : 'Create rule version') : (zh ? '新建规则' : 'New rule')}</DialogTitle>
          <DialogDescription>{zh ? '已发布版本不会覆盖；保存会生成新的版本号。' : 'Published versions are immutable; save creates a new version.'}</DialogDescription>
        </DialogHeader>
        <div className="sr-form-grid">
          <div><Label>{zh ? '规则编码' : 'Rule code'}</Label><Input value={ruleCode} onChange={(event) => setRuleCode(event.target.value)} disabled={Boolean(props.source)} /></div>
          <div><Label>{zh ? '名称' : 'Name'}</Label><Input value={name} onChange={(event) => setName(event.target.value)} /></div>
          <div><Label>{zh ? '类型' : 'Type'}</Label><Select value={ruleType} onValueChange={(value) => setRuleType(value as RuleInput['ruleType'])}><SelectTrigger size="sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="matching">{zh ? '匹配' : 'Matching'}</SelectItem><SelectItem value="enrichment">{zh ? '补全' : 'Enrichment'}</SelectItem><SelectItem value="exception">{zh ? '异常' : 'Exception'}</SelectItem></SelectContent></Select></div>
          <div><Label>{zh ? '状态' : 'Status'}</Label><Select value={status} onValueChange={(value) => setStatus(value as RuleInput['status'])}><SelectTrigger size="sm"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">{zh ? '草稿' : 'Draft'}</SelectItem><SelectItem value="active">{zh ? '启用' : 'Active'}</SelectItem><SelectItem value="paused">{zh ? '停用' : 'Paused'}</SelectItem></SelectContent></Select></div>
          <div><Label>{zh ? '优先级' : 'Priority'}</Label><Input type="number" value={priority} onChange={(event) => setPriority(event.target.value)} /></div>
          <div className="sr-date-pair"><Label>{zh ? '生效期间' : 'Effective period'}</Label><div><Input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} /><Input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} /></div></div>
          <div className="sr-span-2"><Label>{zh ? '条件 JSON' : 'Condition JSON'}</Label><Textarea value={conditionJson} onChange={(event) => setConditionJson(event.target.value)} /></div>
          <div className="sr-span-2"><Label>{zh ? '动作 JSON' : 'Action JSON'}</Label><Textarea value={actionJson} onChange={(event) => setActionJson(event.target.value)} /></div>
          <div className="sr-span-2"><Label>{zh ? '说明' : 'Description'}</Label><Input value={description} onChange={(event) => setDescription(event.target.value)} /></div>
        </div>
        {error && <div className="sr-error">{error}</div>}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={() => props.onOpenChange(false)}>{zh ? '取消' : 'Cancel'}</Button>
          <Button size="sm" disabled={props.busy} onClick={() => void save()}>{zh ? '保存版本' : 'Save version'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function parseObject(value: string) {
  const parsed: unknown = JSON.parse(value)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON must be an object')
  return parsed as JsonObject
}

function ruleTypeLabel(type: string, zh: boolean) {
  return ({ matching: zh ? '匹配规则' : 'Matching', enrichment: zh ? '补全规则' : 'Enrichment', exception: zh ? '异常规则' : 'Exception' } as Record<string, string>)[type] ?? type
}

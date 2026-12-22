import * as React from 'react'
import { AlertCircleIcon, Loading02Icon, Settings02Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { stringValue, type JsonObject } from './bridge'
import { createI18n } from './i18n'

export function copilotModels(copilot: JsonObject | undefined): string[] {
  return Array.isArray(copilot?.['models']) ? copilot['models'].filter((value): value is string => typeof value === 'string' && value.trim().length > 0) : []
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1.5"><span className="text-sm font-medium">{label}</span>{children}</label> }
export function EvaluationModelCard({ i18n, copilots, copilotId, model, configured, source, error, busy, onCopilotChange, onModelChange, onSave }: { i18n: ReturnType<typeof createI18n>; copilots: JsonObject[]; copilotId: string; model: string; configured: boolean; source: string; error: string; busy: boolean; onCopilotChange: (value: string) => void; onModelChange: (value: string) => void; onSave: () => void }) {
  const models = copilotModels(copilots.find((item) => stringValue(item['id']) === copilotId))
  return <section className="mt-3 overflow-hidden rounded-lg border bg-background">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3"><div className="min-w-0"><div className="flex items-center gap-2"><Icon icon={Settings02Icon} className="size-4 shrink-0" /><h2 className="text-sm font-semibold">{i18n.t('evaluationModel')}</h2></div><p className="mt-1 text-xs text-muted-foreground">{i18n.t('evaluationModelHint')}</p></div><Badge variant="outline" className="gap-1 text-[10px] font-normal">{configured ? <Icon icon={Tick02Icon} className="size-3 text-emerald-600" /> : <Icon icon={AlertCircleIcon} className="size-3 text-destructive" />}{configured ? i18n.t('configured') : i18n.t('evaluationNotConfigured')}</Badge></div>
    {error ? <p role="alert" className="p-4 text-sm text-destructive">{error}</p> : source === 'organization_primary' ? <div className="p-4 text-sm" data-testid="evaluation-primary"><p>{i18n.t('evaluationUsingPrimary')}：<strong>{model}</strong></p><p className="mt-1 text-muted-foreground">{i18n.t('evaluationPrimaryHint')}</p></div> : copilots.length ? <div className="grid min-w-0 max-w-4xl gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end [&>label]:min-w-0">
      <Field label={i18n.t('evaluationCopilot')}>
        <Select value={copilotId} onValueChange={onCopilotChange}>
          <SelectTrigger className="w-full min-w-0">
            <SelectValue className="min-w-0 flex-1 text-left" placeholder={i18n.t('chooseEvaluationCopilot')} />
          </SelectTrigger>
          <SelectContent>{copilots.map((item) => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['name']) || stringValue(item['role'])}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label={i18n.t('evaluationModelName')}>
        <Select value={model} onValueChange={onModelChange}>
          <SelectTrigger className="w-full min-w-0">
            <SelectValue className="min-w-0 flex-1 text-left" placeholder={i18n.t('evaluationModelPlaceholder')} />
          </SelectTrigger>
          <SelectContent>{models.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Button size="sm" className="h-9 w-full shrink-0 sm:w-auto" disabled={!copilotId || !model.trim() || busy} onClick={onSave}>
        {busy && <Icon icon={Loading02Icon} className="size-3.5 animate-spin" />}{i18n.t('saveEvaluationModel')}
      </Button>
    </div> : <div className="p-4"><div className="rounded-md border border-dashed p-5 text-center text-xs text-muted-foreground">{i18n.t('evaluationNoCopilot')}</div></div>}
  </section>
}

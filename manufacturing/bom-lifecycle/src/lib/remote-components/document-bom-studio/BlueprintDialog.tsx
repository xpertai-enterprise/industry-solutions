import * as React from 'react'
import { z } from 'zod/v3'
import { ArrowDown02Icon, ArrowUpRight03Icon, GitBranchIcon, WorkflowIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { studioBlueprintSchema, type DocumentBomBlueprint } from '../../document-bom/contracts'
import { studioNavigation } from '../../document-bom/navigation'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { studioI18n, type StudioI18n } from './i18n'

export function BlueprintSteps({ blueprint, i18n, onNode }: { blueprint: DocumentBomBlueprint; i18n: StudioI18n; onNode: (nodeKey: string) => void }) {
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2"><Badge variant="outline">{blueprint.templateKey}@{blueprint.version}</Badge><Badge variant="secondary">{i18n.t('preview')}</Badge></div>
    {(['technical_engineer', 'bom_engineer'] as const).map((role) => <section key={role} className="rounded-xl border p-4"><h3 className="mb-3 text-sm font-medium text-muted-foreground">{i18n.t(role === 'technical_engineer' ? 'intakeRole' : 'bomRole')}</h3><div className="space-y-2">{blueprint.tasks.filter((task) => task.role === role).map((task, index) => <React.Fragment key={task.nodeKey}>{index > 0 && <Icon icon={ArrowDown02Icon} className="ml-5 size-3 text-muted-foreground" />}<Button variant="outline" className="h-auto w-full justify-between py-3" onClick={() => onNode(task.nodeKey)} data-node-key={task.nodeKey}><span>{i18n.localize(task.title)}</span><Icon icon={ArrowUpRight03Icon} className="size-4" /></Button>{task.tab === 'changes' && <p className="flex items-center gap-2 py-1 text-xs text-muted-foreground"><Icon icon={GitBranchIcon} className="size-4 shrink-0" />{i18n.t('reuseRoute')} · {i18n.t('changeRoute')}</p>}{task.tab === 'bom' && <p className="flex items-center gap-2 py-1 text-xs text-muted-foreground"><Icon icon={GitBranchIcon} className="size-4 shrink-0" />{i18n.t('materialRoute')}</p>}</React.Fragment>)}</div></section>)}
    <p className="rounded-lg bg-muted p-3 text-sm">{i18n.t('completeRule')}</p>
  </div>
}

/** The real flow page discovers preview-only blueprints through its existing provider. */
export function DocumentBomFlowPreview({ locale, initialTemplate = '', initialProduct = '' }: { locale: string; initialTemplate?: string; initialProduct?: string }) {
  const i18n = studioI18n(locale)
  const [open, setOpen] = React.useState(false)
  const [catalog, setCatalog] = React.useState<Array<DocumentBomBlueprint & { caseId: string }>>([])
  const [selected, setSelected] = React.useState(initialTemplate)
  const [error, setError] = React.useState(false)
  React.useEffect(() => { if (initialTemplate) { setSelected(initialTemplate); setOpen(true) } }, [initialTemplate])
  const load = React.useCallback(async () => {
    setError(false)
    try {
      const result = await remoteBridge.requestData({ parameters: { table: 'document_bom_preview_templates' } })
      const entries = z.array(studioBlueprintSchema.extend({ caseId: z.string() })).min(1).parse(result['items'])
      setCatalog(entries)
      setSelected((current) => entries.some((item) => item.templateKey === current) ? current : entries[0].templateKey)
    } catch { setError(true) }
  }, [])
  React.useEffect(() => { if (open) void load() }, [open, load])
  const blueprint = catalog.find((item) => item.templateKey === selected)
  const navigate = async (nodeKey: string) => {
    if (!blueprint) return
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', studioNavigation(blueprint, { caseId: blueprint.caseId, nodeKey, ...(initialProduct && initialTemplate === selected ? { productLineId: initialProduct } : {}) }))
      if (result['success'] === false) throw new Error('navigation_failed')
      setOpen(false)
    } catch { setError(true) }
  }
  return <><Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="document-bom-preview-templates"><Icon icon={WorkflowIcon} className="size-4" />{i18n.t('previewTemplates')}</Button><Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{i18n.t('previewTemplates')}</DialogTitle><DialogDescription>{i18n.t('flowDescription')}</DialogDescription></DialogHeader>{error ? <div role="alert" className="space-y-3"><p>{i18n.t('error')}</p><Button variant="outline" onClick={() => void load()}>{i18n.t('refresh')}</Button></div> : !blueprint ? <p role="status">{i18n.t('loading')}</p> : <><Select value={selected} onValueChange={setSelected}><SelectTrigger aria-label={i18n.t('chooseTemplate')}><SelectValue /></SelectTrigger><SelectContent>{catalog.map((item) => <SelectItem key={item.templateKey} value={item.templateKey}>{i18n.localize(item.title)}</SelectItem>)}</SelectContent></Select><BlueprintSteps blueprint={blueprint} i18n={i18n} onNode={(key) => void navigate(key)} /></>}</DialogContent></Dialog></>
}

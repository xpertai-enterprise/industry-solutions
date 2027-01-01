import * as React from 'react'
import { ArrowRight01Icon, Tick02Icon, UnfoldMoreIcon, WorkflowIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Badge,
  buttonVariants,
  cn
} from '@xpert-ai/plugin-shadcn-ui'
import type { CaseSelectorItem } from './case-selector-model'
import type { CaseSelectorI18n } from './case-selector-messages'
import { caseLabel, caseProgressSummary, caseStatusPresentation, flowTemplateIncludes, resolveFlowTemplates, sortCasesByUpdatedAt, type FlowTemplateOption } from './case-selector-model'

export type { FlowTemplateOption } from './case-selector-model'

const stringValue = (value: string | undefined) => value ?? ''

export function CaseSelector({
  cases,
  loadCases,
  templates,
  selectedCaseId,
  activeTemplate,
  i18n,
  onChange,
  disabled = false,
  className,
  id
}: {
  cases: readonly CaseSelectorItem[]
  loadCases?: () => Promise<CaseSelectorItem[]>
  templates: FlowTemplateOption[]
  selectedCaseId: string
  activeTemplate: FlowTemplateOption
  i18n: CaseSelectorI18n
  onChange: (caseId: string) => void
  disabled?: boolean
  className?: string
  id?: string
}) {
  const generatedId = React.useId()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [catalog, setCatalog] = React.useState<CaseSelectorItem[] | 'failed'>()
  React.useEffect(() => {
    if (!open || !loadCases) return
    let current = true
    loadCases().then(items => { if (current) setCatalog(items) }, () => { if (current) setCatalog('failed') })
    return () => { current = false }
  }, [open, loadCases])
  const visible = loadCases && Array.isArray(catalog) ? catalog : cases
  const sortedCases = React.useMemo(() => sortCasesByUpdatedAt(visible), [visible])
  const resolvedTemplates = React.useMemo(
    () => resolveFlowTemplates(sortedCases, templates, activeTemplate),
    [activeTemplate, sortedCases, templates]
  )
  const selectedCase = sortedCases.find(item => item.id === selectedCaseId) ?? cases.find(item => item.id === selectedCaseId)
  const selectedCaseTemplateKey = stringValue(selectedCase?.['flowTemplateKey']) || activeTemplate.key
  const selectedTemplate = resolvedTemplates.find((item) => flowTemplateIncludes(item, selectedCaseTemplateKey)) ?? activeTemplate
  const selectedTemplateKey = selectedTemplate.key
  const [draftTemplateKey, setDraftTemplateKey] = React.useState(selectedTemplateKey)
  const draftTemplate = resolvedTemplates.find((item) => item.key === draftTemplateKey) ?? selectedTemplate
  const templateCases = sortedCases.filter((item) => flowTemplateIncludes(draftTemplate, stringValue(item['flowTemplateKey'])))

  const changeOpen = (next: boolean) => {
    setCatalog(undefined)
    setOpen(next)
    setQuery('')
    if (next) setDraftTemplateKey(selectedTemplateKey)
  }

  const selectTemplate = (templateKey: string) => {
    setDraftTemplateKey(templateKey)
    setQuery('')
  }

  return <Popover open={open} onOpenChange={changeOpen}>
    <PopoverTrigger
      id={id ?? generatedId}
      disabled={disabled}
      type="button"
      role="combobox"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={i18n.t('actions.selectFlowAndCase')}
      data-testid="case-select"
      className={cn(
        buttonVariants({ variant: 'outline' }),
        'h-9 min-w-0 w-full justify-between bg-background px-3 font-normal',
        className
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon icon={WorkflowIcon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="max-w-36 truncate font-medium">{selectedTemplate.title || selectedTemplate.key}</span>
        {selectedTemplate.version > 0 && <span className="shrink-0 text-xs text-muted-foreground">v{selectedTemplate.version}</span>}
        <Icon icon={ArrowRight01Icon} className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate" title={caseLabel(selectedCase)}>{caseLabel(selectedCase) || i18n.t('actions.selectCase')}</span>
      </span>
      <Icon icon={UnfoldMoreIcon} className="size-4 shrink-0 opacity-50" aria-hidden="true" />
    </PopoverTrigger>
    <PopoverContent align="start" className="w-[min(620px,calc(100vw-2rem))] p-0" data-testid="case-select-content">
      <div className="border-b px-3 py-2">
        <p className="text-sm font-medium">{i18n.t('actions.selectFlowAndCase')}</p>
        <p className="text-xs text-muted-foreground" role="status">
          {loadCases && !catalog ? i18n.t('state.loadingCases') : catalog === 'failed' ? i18n.t('state.caseLoadFailed') : i18n.t('actions.selectFlowFirst')}
        </p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="border-b bg-muted/30 p-1.5 sm:border-b-0 sm:border-r" aria-label={i18n.t('actions.selectFlowTemplate')}>
          <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{i18n.t('actions.selectFlowTemplate')}</p>
          <div className="flex gap-1 overflow-x-auto sm:block sm:space-y-1">
            {resolvedTemplates.map((template) => {
              const selected = template.key === draftTemplate.key
              return <button
                key={template.key}
                type="button"
                aria-pressed={selected}
                className={cn(
                  'min-w-40 rounded-md px-2 py-2 text-left text-sm transition-colors sm:min-w-0 sm:w-full',
                  selected ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                )}
                onClick={() => selectTemplate(template.key)}
                data-testid={`flow-template-option-${template.key}`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{template.title || template.key}</span>
                  {selected && <Icon icon={Tick02Icon} className="size-4 shrink-0" aria-hidden="true" />}
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {template.version > 0 ? `v${template.version} · ` : ''}{i18n.t('actions.templateCaseCount', { count: template.caseCount })}
                </span>
              </button>
            })}
          </div>
        </nav>
        <Command shouldFilter>
          <CommandInput
            value={query}
            onValueChange={(next) => setQuery(next.slice(0, 80))}
            placeholder={i18n.t('actions.searchCase')}
            data-testid="case-select-search"
          />
          <CommandList className="max-h-80">
            <CommandEmpty>{i18n.t('state.noCasesForTemplate')}</CommandEmpty>
            <CommandGroup heading={i18n.t('actions.casesInTemplate')}>
              {templateCases.map((item) => {
                const caseId = stringValue(item['id'])
                const label = caseLabel(item)
                const selected = caseId === selectedCaseId
                const updatedAt = stringValue(item['updatedAt'])
                const status = caseStatusPresentation(item.progress?.status ?? stringValue(item['status']))
                const progress = item.progress ? caseProgressSummary(item.progress, i18n) : ''
                return <CommandItem
                  key={caseId}
                  value={caseId}
                  keywords={[item.caseNo, item.title, item.customerCode ?? '']}
                  data-checked={selected ? 'true' : 'false'}
                  onSelect={() => { onChange(caseId); changeOpen(false) }}
                  data-testid={`case-option-${caseId}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={label}>{label}</span>
                    {progress && <span className="block text-xs text-muted-foreground" data-testid={`case-option-progress-${caseId}`}>{progress}</span>}
                    {updatedAt && <span className="block truncate text-xs text-muted-foreground">{i18n.t('app.updated')} · {i18n.formatDate(updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>}
                  </span>
                  <Badge
                    variant="outline"
                    className={cn('shrink-0 font-normal', status.tone)}
                    data-testid={`case-option-status-${caseId}`}
                  >
                    {i18n.t(status.messageKey)}
                  </Badge>
                  {selected && <Icon icon={Tick02Icon} className="size-4 shrink-0" aria-hidden="true" />}
                </CommandItem>
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </div>
    </PopoverContent>
  </Popover>
}

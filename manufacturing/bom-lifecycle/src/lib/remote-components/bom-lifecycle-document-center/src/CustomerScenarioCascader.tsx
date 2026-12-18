import * as React from 'react'
import {
  Add01Icon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Loading02Icon,
  Search01Icon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import { Icon, Button, Input, Popover, PopoverContent, PopoverTrigger, cn } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { createI18n } from './i18n'
import { ScenarioCreationDialogs } from './ScenarioCreationDialogs'

type I18n = ReturnType<typeof createI18n>
const PAGE_SIZE = 20

/** Browsing a parent never commits selection. Each column fetches its own bounded server page. */
export function CustomerScenarioCascader({ customerCode, selectedCase, disabled, onSelect, onCustomerCreated, i18n }: {
  customerCode: string; selectedCase?: JsonObject; disabled: boolean
  onSelect: (customerCode: string, item: JsonObject) => void; onCustomerCreated: (code: string) => void; i18n: I18n
}) {
  const [open, setOpen] = React.useState(false)
  const [browsedCustomer, setBrowsedCustomer] = React.useState(customerCode)
  const [creation, setCreation] = React.useState<'customer' | 'scenario'>()
  const [options, setOptions] = React.useState<JsonObject>()
  const [canCreate, setCanCreate] = React.useState(false)
  const [optionsError, setOptionsError] = React.useState(false)
  React.useEffect(() => {
    if (!open) return
    let active = true
    setCanCreate(false); setOptionsError(false)
    void remoteBridge.requestData({ parameters: { table: 'creation_options' } }).then((response) => {
      if (!active) return
      setOptions(objectValue(response['item'])); setCanCreate(objectValue(response['meta'])?.['canCreate'] === true)
    }).catch(() => { if (active) setOptionsError(true) })
    return () => { active = false }
  }, [open])
  const beginCreation = (mode: 'customer' | 'scenario') => { setOpen(false); setCreation(mode) }
  const selectCustomer = (code: string) => setBrowsedCustomer(code)
  const caseLabel = selectedCase ? `${stringValue(selectedCase['caseNo'])} · ${stringValue(selectedCase['title'])}` : ''
  return <div className="w-72 min-w-0 max-w-full sm:w-96" data-testid="customer-scenario-cascader">
    <span className="sr-only" id="customer-scenario-label">{i18n.t('customerScenario')}</span>
    <Popover open={open} onOpenChange={(value) => { if (value) setBrowsedCustomer(customerCode); setOpen(value) }}>
      <PopoverTrigger asChild><Button variant="outline" size="sm" disabled={disabled} aria-labelledby="customer-scenario-label" className="h-8 w-full justify-between gap-2 px-2.5 py-0 text-left font-normal" title={`${customerCode} / ${caseLabel}`}>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs"><span className="max-w-28 truncate text-muted-foreground">{customerCode || i18n.t('selectCustomer')}</span><Icon icon={ArrowRight01Icon} className="size-3 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0 flex-1 truncate">{caseLabel || i18n.t('selectCase')}</span></span><Icon icon={ArrowDown01Icon} className="size-3.5 shrink-0 text-muted-foreground" />
      </Button></PopoverTrigger>
      <PopoverContent align="end" className="w-[min(600px,calc(100vw-32px))] p-0" aria-label={i18n.t('customerScenario')}>
        {open && <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] divide-x">
          <OptionColumn key="customers" onCreate={canCreate ? () => beginCreation('customer') : undefined} table="case_customers" selectedId={browsedCustomer} i18n={i18n} onSelect={(item) => selectCustomer(stringValue(item['customerCode']))} />
          <OptionColumn key={browsedCustomer} onCreate={canCreate ? () => beginCreation('scenario') : undefined} table="case_scopes" customerCode={browsedCustomer} selectedId={stringValue(selectedCase?.['id'])} i18n={i18n} onSelect={(item) => { onSelect(browsedCustomer, item); setOpen(false) }} />
        </div>}
        {optionsError && <p role="status" className="border-t px-3 py-2 text-xs text-muted-foreground">{i18n.t('optionsFailed')}</p>}
      </PopoverContent>
    </Popover>
    {creation && options && <ScenarioCreationDialogs mode={creation} customerCode={browsedCustomer} options={options} i18n={i18n} onClose={() => setCreation(undefined)}
      onCustomerCreated={(code) => { setBrowsedCustomer(code); onCustomerCreated(code); setCreation(undefined); setOpen(true) }}
      onScenarioCreated={(code, item) => { onSelect(code, item); setCreation(undefined); setOpen(false) }} />}
  </div>
}

function OptionColumn({ table, customerCode, selectedId, onSelect, onCreate, i18n }: {
  table: 'case_customers' | 'case_scopes'; customerCode?: string; selectedId: string
  onCreate?: () => void; onSelect: (item: JsonObject) => void; i18n: I18n
}) {
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [retry, setRetry] = React.useState(0)
  const [result, setResult] = React.useState<{ items: JsonObject[]; hasMore: boolean }>({ items: [], hasMore: false })
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState(false)
  const isCustomer = table === 'case_customers'
  React.useEffect(() => {
    let active = true
    setLoading(true); setError(false); setResult({ items: [], hasMore: false })
    if (!isCustomer && !customerCode) { setLoading(false); return }
    const timer = window.setTimeout(() => {
      void remoteBridge.requestData({ page, pageSize: PAGE_SIZE, search, parameters: { table, ...(customerCode ? { customerCode } : {}) } })
        .then((response) => { if (active) setResult({ items: objectArray(response['items']), hasMore: isCustomer ? objectValue(response['meta'])?.['hasMore'] === true : numberValue(response['total']) > page * PAGE_SIZE }) })
        .catch(() => { if (active) setError(true) })
        .finally(() => { if (active) setLoading(false) })
    }, search ? 200 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [customerCode, isCustomer, page, retry, search, table])
  const label = i18n.t(isCustomer ? 'customer' : 'case')
  return <section className="flex min-w-0 flex-col" aria-label={label}>
    <div className="border-b p-2"><div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-1"><p className="text-xs font-medium">{label}</p>{onCreate && <Button variant="ghost" size="sm" className="h-7 gap-1 px-1.5 text-xs" disabled={!isCustomer && !customerCode} onClick={onCreate}><Icon icon={Add01Icon} className="size-3.5" aria-hidden />{i18n.t(isCustomer ? 'createCustomer' : 'createScenario')}</Button>}</div><div className="relative"><Icon icon={Search01Icon} className="absolute left-2 top-2 size-3.5 text-muted-foreground" /><Input aria-label={i18n.t(isCustomer ? 'searchCustomers' : 'searchScenarios')} placeholder={i18n.t(isCustomer ? 'searchCustomers' : 'searchScenarios')} value={search} disabled={!isCustomer && !customerCode} onChange={(event) => { setSearch(event.target.value); setPage(1) }} className="h-7 pl-7 text-xs" /></div></div>
    <div className="h-64 overflow-auto p-1" aria-busy={loading}>
      {loading ? <div role="status" className="flex items-center gap-2 p-3 text-xs text-muted-foreground"><Icon icon={Loading02Icon} className="size-3.5 animate-spin" />{i18n.t('loadingOptions')}</div> : error ? <div role="alert" className="p-3 text-xs"><p>{i18n.t('optionsFailed')}</p><Button variant="outline" size="sm" className="mt-2" onClick={() => setRetry((value) => value + 1)}>{i18n.t('retryOptions')}</Button></div> : !result.items.length ? <div className="p-3 text-xs text-muted-foreground"><p>{i18n.t(!isCustomer && !customerCode ? 'selectCustomer' : 'noOptions')}</p>{onCreate && (isCustomer || customerCode) && <Button variant="outline" size="sm" className="mt-3 gap-1 text-xs" onClick={onCreate}><Icon icon={Add01Icon} className="size-3.5" aria-hidden />{i18n.t(isCustomer ? 'createCustomer' : 'createScenario')}</Button>}</div> : result.items.map((item) => {
      const id = stringValue(item[isCustomer ? 'customerCode' : 'id'])
      const selected = id === selectedId
      const name = isCustomer ? id : stringValue(item['caseNo'])
      return <button type="button" key={id} aria-pressed={selected} onClick={() => onSelect(item)} className={cn('flex w-full items-center gap-2 rounded px-2 py-2 text-left text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', selected && 'bg-accent font-medium')}>
        <span className="min-w-0 flex-1"><span className="block truncate" title={name}>{name}</span><span className="mt-0.5 block truncate text-[10px] text-muted-foreground" title={stringValue(item['title'])}>{isCustomer ? i18n.t('caseCount', { count: numberValue(item['caseCount']) }) : stringValue(item['title'])}</span></span>{isCustomer ? <Icon icon={ArrowRight01Icon} className="size-3 shrink-0" /> : selected ? <Icon icon={Tick02Icon} className="size-3 shrink-0" /> : null}
      </button>
    })}</div>
    <div className="flex items-center justify-between border-t p-1 text-[10px] text-muted-foreground"><Button variant="ghost" size="icon" className="size-6" disabled={loading || page === 1} aria-label={i18n.t('previousPage')} onClick={() => setPage((value) => value - 1)}><Icon icon={ArrowLeft01Icon} className="size-3" /></Button><span>{page}</span><Button variant="ghost" size="icon" className="size-6" disabled={loading || !result.hasMore} aria-label={i18n.t('nextPage')} onClick={() => setPage((value) => value + 1)}><Icon icon={ArrowRight01Icon} className="size-3" /></Button></div>
  </section>
}

import * as React from 'react'
import { createCaseAttempt } from '../../shared/case-creation-attempt'
import { assertNavigationSuccess } from '../../shared/case-project-navigation'
import { Loading02Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { CreateCaseDialog, type CreateCaseInput } from '../../bom-lifecycle-flow/src/flow/CreateCaseDialog'
import { createI18n as createFlowI18n } from '../../bom-lifecycle-flow/src/i18n'
import type { createI18n } from './i18n'

type I18n = ReturnType<typeof createI18n>
export function ScenarioCreationDialogs({ mode, customerCode, options, i18n, onClose, onCustomerCreated, onScenarioCreated }: {
  mode: 'customer' | 'scenario'; customerCode: string; options: JsonObject; i18n: I18n
  onClose: () => void; onCustomerCreated: (code: string) => void; onScenarioCreated: (code: string, item: JsonObject) => void
}) {
  const [code, setCode] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const submitting = React.useRef(false)
  const [creationAttempt] = React.useState(createCaseAttempt)
  const flowI18n = React.useMemo(() => createFlowI18n(i18n.locale), [i18n.locale])
  const createScenario = async (input: CreateCaseInput) => {
    if (submitting.current) return false
    submitting.current = true; setBusy(true); setError('')
    try {
      const values = { ...input, customerCode }
      const result = await remoteBridge.executeAction('create_case', { ...values, idempotencyKey: creationAttempt.id(values) })
      if (result['success'] !== true) { assertNavigationSuccess(result); throw new Error(i18n.t('createFailed')) }
      const receipt = objectValue(objectValue(result['data'])?.['receipt'])
      const caseId = stringValue(receipt?.['caseId'])
      if (!caseId) throw new Error('missing_case')
      // The receipt is authoritative; a subsequent refresh will load the complete scope.
      onScenarioCreated(customerCode, { ...input, id: caseId, customerCode, caseRevision: receipt?.['revision'] ?? 1, status: 'not_initialized' })
      creationAttempt.clear()
      remoteBridge.notify('success', i18n.t('scenarioCreated'))
      return true
    } catch (cause) { remoteBridge.notify('error', cause instanceof Error ? cause.message : i18n.t('createFailed')); return false }
    finally { submitting.current = false; setBusy(false) }
  }
  const createCustomer = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!code.trim() || submitting.current) return
    submitting.current = true; setBusy(true); setError('')
    try {
      const result = await remoteBridge.executeAction('create_customer', { customerCode: code.trim() })
      if (result['success'] !== true) throw new Error('create_failed')
      const createdCode = stringValue(objectValue(result['data'])?.['customerCode'])
      if (!createdCode) throw new Error('missing_customer')
      onCustomerCreated(createdCode)
      remoteBridge.notify('success', i18n.t('customerCreated'))
    } catch { setError(i18n.t('createFailed')) }
    finally { submitting.current = false; setBusy(false) }
  }
  if (mode === 'scenario') return <CreateCaseDialog open creating={busy} optionsLoading={false} fixedCustomerCode={customerCode}
    customerOptions={[{ value: customerCode, label: customerCode }]} productFamilyOptions={objectArray(options['productFamilies']).map((item) => ({ value: stringValue(item['value']), label: stringValue(item['label']), description: stringValue(item['description']) }))}
    flowTemplateOptions={objectArray(options['flowTemplates']).map((item) => ({ value: stringValue(item['value']), label: localizedLabel(item['label'], i18n.locale), description: localizedLabel(item['description'], i18n.locale), caseType: 'bom' }))}
    i18n={flowI18n} onOpenChange={(open) => { if (!open) onClose() }} onCreate={createScenario} />
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="flex max-h-[calc(100dvh-32px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
      <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10"><DialogTitle>{i18n.t('createCustomer')}</DialogTitle><DialogDescription>{i18n.t('customerCodeHint')}</DialogDescription></DialogHeader>
      <form className="flex min-h-0 flex-col" onSubmit={(event) => void createCustomer(event)}>
        <div className="min-h-0 w-full overflow-y-auto overflow-x-hidden"><div className="space-y-2 px-4 py-4"><label className="text-sm font-medium" htmlFor="new-customer-code">{i18n.t('customerCode')}</label><Input id="new-customer-code" autoFocus required maxLength={80} disabled={busy} placeholder={i18n.t('customerCodePlaceholder')} value={code} onChange={(event) => setCode(event.target.value)} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div></div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t px-4 py-3"><Button variant="outline" type="button" disabled={busy} onClick={onClose}>{i18n.t('cancel')}</Button><Button type="submit" disabled={busy || !code.trim()}>{busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" aria-hidden />}{i18n.t(busy ? 'creating' : 'createCustomer')}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

/** Platform metadata is localized only at the boundary. */
function localizedLabel(value: JsonObject[string], locale: I18n['locale']) {
  if (typeof value === 'string') return value
  const labels = objectValue(value)
  return stringValue(labels?.[locale === 'zh-Hans' ? 'zh_Hans' : 'en_US']) || stringValue(labels?.['en_US'])
}

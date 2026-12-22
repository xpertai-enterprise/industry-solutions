import * as React from 'react'
import { Loading02Icon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input
} from '@xpert-ai/plugin-shadcn-ui'
import type { I18n } from '../i18n'
import { ComboboxSelect } from '../shared/combobox-select'
import { resolveCustomSelectionCandidate, type CreateCaseSelectionOption } from './create-case-options'

export interface CreateCaseInput {
  caseNo: string
  title: string
  customerCode: string
  productFamily?: string
  caseType: 'sales_inquiry' | 'bom'
  flowTemplateKey: string
  applicationScenario?: string
  quantity?: number
  requestedDeliveryDate?: string
}

export type { CreateCaseSelectionOption } from './create-case-options'

export function CreateCaseDialog({ open, creating, optionsLoading, customerOptions, productFamilyOptions, flowTemplateOptions, i18n, onOpenChange, onCreate, fixedCustomerCode }: {
  fixedCustomerCode?: string
  open: boolean
  creating: boolean
  optionsLoading: boolean
  customerOptions: CreateCaseSelectionOption[]
  productFamilyOptions: CreateCaseSelectionOption[]
  flowTemplateOptions: CreateCaseSelectionOption[]
  i18n: I18n
  onOpenChange: (open: boolean) => void
  onCreate: (input: CreateCaseInput) => Promise<boolean>
}) {
  const [caseNo, setCaseNo] = React.useState('')
  const [title, setTitle] = React.useState('')
  const [customerCode, setCustomerCode] = React.useState('')
  const [productFamily, setProductFamily] = React.useState('')
  const [flowTemplateKey, setFlowTemplateKey] = React.useState('')
  const [applicationScenario, setApplicationScenario] = React.useState('')
  const [quantity, setQuantity] = React.useState('')
  const [requestedDeliveryDate, setRequestedDeliveryDate] = React.useState('')
  const [showValidation, setShowValidation] = React.useState(false)
  const selectedTemplate = flowTemplateOptions.find((option) => option.value === flowTemplateKey)
  const caseType = selectedTemplate?.caseType ?? 'bom'
  const salesInquiry = caseType === 'sales_inquiry'

  const reset = () => {
    setCaseNo('')
    setTitle('')
    setCustomerCode('')
    setProductFamily('')
    setFlowTemplateKey('')
    setApplicationScenario('')
    setQuantity('')
    setRequestedDeliveryDate('')
    setShowValidation(false)
  }

  const changeOpen = (next: boolean) => {
    if (creating) return
    onOpenChange(next)
    if (!next) reset()
  }

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalizedCaseNo = caseNo.trim()
    const normalizedTitle = title.trim()
    const normalizedCustomerCode = (fixedCustomerCode ?? customerCode).trim()
    const normalizedProductFamily = productFamily.trim()
    const normalizedScenario = applicationScenario.trim()
    const normalizedQuantity = Number(quantity)
    if (!normalizedCaseNo || !normalizedTitle || !normalizedCustomerCode || !flowTemplateKey
      || (salesInquiry && (!normalizedProductFamily || !normalizedScenario || !Number.isInteger(normalizedQuantity) || normalizedQuantity <= 0))) {
      setShowValidation(true)
      return
    }
    const created = await onCreate({
      caseNo: normalizedCaseNo,
      title: normalizedTitle,
      customerCode: normalizedCustomerCode,
      caseType,
      flowTemplateKey,
      ...(normalizedProductFamily ? { productFamily: normalizedProductFamily } : {}),
      ...(salesInquiry ? {
        applicationScenario: normalizedScenario,
        quantity: normalizedQuantity,
        ...(requestedDeliveryDate ? { requestedDeliveryDate } : {})
      } : {})
    })
    if (created) {
      onOpenChange(false)
      reset()
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogContent className="flex max-h-[calc(100dvh-32px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl" data-testid="create-case-dialog">
      <form className="flex min-h-0 flex-col" onSubmit={(event) => void submit(event)}>
        <DialogHeader className="shrink-0 border-b px-4 py-4 pr-10">
          <DialogTitle>{i18n.t('createCase.title')}</DialogTitle>
          <DialogDescription>{i18n.t('createCase.description')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 w-full overflow-y-auto overflow-x-hidden"><div className="grid min-w-0 gap-4 px-4 py-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="create-flow-template" label={i18n.t('createCase.flowTemplate')} required invalid={showValidation && !flowTemplateKey} message={i18n.t('createCase.required')}>
              <SearchableSelect id="create-flow-template" value={flowTemplateKey} options={flowTemplateOptions} placeholder={optionsLoading ? i18n.t('createCase.optionsLoading') : i18n.t('createCase.flowTemplatePlaceholder')} searchPlaceholder={i18n.t('createCase.searchFlowTemplate')} emptyLabel={i18n.t('createCase.noFlowTemplates')} disabled={optionsLoading} invalid={showValidation && !flowTemplateKey} onChange={setFlowTemplateKey} />
            </Field>
          </div>
          <Field id="create-case-number" label={i18n.t('createCase.caseNo')} required invalid={showValidation && !caseNo.trim()} message={i18n.t('createCase.required')}>
            <Input id="create-case-number" value={caseNo} onChange={(event) => setCaseNo(event.target.value)} placeholder={i18n.t('createCase.caseNoPlaceholder')} maxLength={80} autoFocus aria-invalid={showValidation && !caseNo.trim()} data-testid="create-case-number" />
          </Field>
          <Field id="create-customer-code" label={i18n.t('createCase.customerCode')} required invalid={showValidation && !(fixedCustomerCode ?? customerCode).trim()} message={i18n.t('createCase.required')}>
            <SearchableSelect
              id="create-customer-code"
              value={fixedCustomerCode ?? customerCode}
              options={customerOptions}
              placeholder={optionsLoading ? i18n.t('createCase.optionsLoading') : i18n.t('createCase.customerCodePlaceholder')}
              searchPlaceholder={i18n.t('createCase.searchCustomerCode')}
              emptyLabel={i18n.t('createCase.noCustomerCodes')}
              customValueLabel={(candidate) => i18n.t('createCase.useNewCustomerCode', { value: candidate })}
              disabled={optionsLoading || Boolean(fixedCustomerCode)}
              invalid={showValidation && !(fixedCustomerCode ?? customerCode).trim()}
              onChange={setCustomerCode}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field id="create-case-title" label={i18n.t('createCase.caseTitle')} required invalid={showValidation && !title.trim()} message={i18n.t('createCase.required')}>
              <Input id="create-case-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={i18n.t('createCase.titlePlaceholder')} maxLength={240} aria-invalid={showValidation && !title.trim()} data-testid="create-case-title" />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field id="create-product-family" label={i18n.t('createCase.productFamily')} required={salesInquiry} invalid={showValidation && salesInquiry && !productFamily.trim()} message={i18n.t('createCase.required')}>
              <SearchableSelect
                id="create-product-family"
                value={productFamily}
                options={productFamilyOptions}
                placeholder={optionsLoading ? i18n.t('createCase.optionsLoading') : i18n.t('createCase.productFamilyPlaceholder')}
                searchPlaceholder={i18n.t('createCase.searchProductFamily')}
                emptyLabel={i18n.t('createCase.noProductFamilies')}
                clearLabel={i18n.t('createCase.productFamilyNone')}
                disabled={optionsLoading}
                invalid={showValidation && salesInquiry && !productFamily.trim()}
                onChange={setProductFamily}
              />
            </Field>
          </div>
          {salesInquiry && <>
            <div className="sm:col-span-2">
              <Field id="create-application-scenario" label={i18n.t('createCase.applicationScenario')} required invalid={showValidation && !applicationScenario.trim()} message={i18n.t('createCase.required')}>
                <Input id="create-application-scenario" value={applicationScenario} onChange={(event) => setApplicationScenario(event.target.value)} placeholder={i18n.t('createCase.applicationScenarioPlaceholder')} maxLength={500} aria-invalid={showValidation && !applicationScenario.trim()} />
              </Field>
            </div>
            <Field id="create-inquiry-quantity" label={i18n.t('createCase.quantity')} required invalid={showValidation && (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0)} message={i18n.t('createCase.required')}>
              <Input id="create-inquiry-quantity" type="number" min={1} step={1} value={quantity} onChange={(event) => setQuantity(event.target.value)} aria-invalid={showValidation && (!Number.isInteger(Number(quantity)) || Number(quantity) <= 0)} />
            </Field>
            <Field id="create-requested-date" label={i18n.t('createCase.requestedDeliveryDate')}>
              <Input id="create-requested-date" type="date" value={requestedDeliveryDate} onChange={(event) => setRequestedDeliveryDate(event.target.value)} />
            </Field>
          </>}
        </div>
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={() => changeOpen(false)} disabled={creating}>{i18n.t('actions.cancel')}</Button>
          <Button type="submit" disabled={creating || optionsLoading} data-testid="submit-create-case">
            {creating && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}
            {i18n.t('createCase.submit')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function SearchableSelect({ id, value, options, placeholder, searchPlaceholder, emptyLabel, clearLabel, customValueLabel, disabled = false, invalid = false, onChange }: {
  id: string
  value: string
  options: CreateCaseSelectionOption[]
  placeholder: string
  searchPlaceholder: string
  emptyLabel: string
  clearLabel?: string
  customValueLabel?: (value: string) => string
  disabled?: boolean
  invalid?: boolean
  onChange: (value: string) => void
}) {
  return <ComboboxSelect
      id={id}
      value={value}
      options={options}
      placeholder={placeholder}
      searchPlaceholder={searchPlaceholder}
      emptyLabel={emptyLabel}
      clearLabel={clearLabel}
      disabled={disabled}
      invalid={invalid}
      modal
      triggerClassName="w-full"
      getCustomOption={customValueLabel ? (query) => {
        const customCandidate = resolveCustomSelectionCandidate(query, options, true)
        return customCandidate ? { value: customCandidate, label: customValueLabel(customCandidate) } : undefined
      } : undefined}
      onChange={onChange}
    />
}

function Field({ id, label, required = false, invalid = false, message, children }: {
  id: string
  label: string
  required?: boolean
  invalid?: boolean
  message?: string
  children: React.ReactNode
}) {
  return <div className="grid gap-2">
    <label htmlFor={id} className="flex gap-1 text-sm font-medium leading-none">{label}{required && <span className="text-destructive" aria-hidden>*</span>}</label>
    {children}
    {invalid && message && <p className="text-xs text-destructive" role="alert">{message}</p>}
  </div>
}

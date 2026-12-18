import * as React from 'react'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'
import { bomValidationReasons } from './validation-reasons'

export function ValidationReasons({ check, product, i18n, runtime }: { check: StudioProduct['checks'][number]; product: StudioProduct; i18n: StudioI18n; runtime?: StudioRuntime['products'][number] }) {
  if (check.passed) return null
  const reasons = bomValidationReasons(check, product, i18n, runtime)
  return <div className="min-w-0 space-y-2 text-sm" data-testid="bom-validation-reasons">
    <p className="font-medium text-destructive">{i18n.t('validationReasons')}</p>
    {reasons.length ? <><ul className="list-disc space-y-1 pl-5 text-muted-foreground">{reasons.map(reason => <li className="break-words" key={reason.key}>{reason.message}</li>)}</ul><p className="text-xs text-muted-foreground">{i18n.t('validationRetryHint')}</p></> : <p className="text-muted-foreground">{i18n.t('validationReasonsMissing')}</p>}
  </div>
}

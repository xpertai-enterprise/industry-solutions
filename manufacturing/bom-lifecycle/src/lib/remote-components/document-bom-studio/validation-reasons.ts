import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'
import { validationIssueMessages } from './validation-messages'

export function bomValidationReasons(check: StudioProduct['checks'][number], product: StudioProduct, i18n: StudioI18n, runtime?: StudioRuntime['products'][number]) {
  if (check.passed) return []
  // Legacy snapshots did not include issues. An explicit empty result must not
  // acquire unrelated product blockers or reasons from an older validation.
  const issues = check.issues ?? product.blockers.map(issue => i18n.localize(issue))
  return [...new Set(issues)].map(issue => {
    const separator = issue.indexOf(':')
    const code = separator < 0 ? issue : issue.slice(0, separator)
    const target = separator < 0 ? '' : issue.slice(separator + 1)
    if (!Object.prototype.hasOwnProperty.call(validationIssueMessages, code)) return { key: issue, message: i18n.t('validationUnknown', { reason: issue }) }
    const feature = runtime?.featureContract.find(f => f.key === target)
    const field = product.featureGroups.flatMap(group => group.fields).find(f => f.key === target) ?? product.features.find(f => f.key === target)
    const component = runtime?.componentChanges.find(c => c.id === target || `component:${c.id}` === target || `change:component:${c.id}` === target)
    const operation = product.operations.find(o => o.id === target)
    const node = [...product.bom, ...(product.proposedTree ?? []), ...product.referenceTree].find(n => n.key === target || n.key === operation?.targetKey)
    const subject = feature?.name ?? (field ? i18n.localize(field.name) : undefined) ?? component?.materialName ?? (node ? i18n.localize(node.name) : undefined) ?? (operation ? i18n.localize(operation.title) : target)
    const message = i18n.t(validationIssueMessages[code as keyof typeof validationIssueMessages])
    return { key: issue, message: subject ? i18n.t('validationSubject', { subject, reason: message }) : message }
  })
}

import type { StudioRuntime } from './ui-contracts'
import type { EngineeringLine } from './engineering'
import { componentAttributes, componentRequirementBindings, componentRequirementTasks } from './component-requirements'

export function currentAgentProduct(product: StudioRuntime['products'][number]) {
  return { ...product,
    featureReviews: product.featureReviews.filter(review => review.current),
    featureInvestigations: product.featureInvestigations.filter(investigation => investigation.current),
    componentPlanning: {
      authoritativeValues: 'observations are the current feature values. Only current featureReviews are included. Historical decisions must not override observations.',
      requirementBindings: product.componentInvestigations ? [] : componentRequirementBindings,
      tasks: product.componentInvestigations ?? componentRequirementTasks(product.observations),
      manualDecisions: 'Component records with humanEdit are protected human decisions. Preserve them, including withdrawn records; do not resubmit them under the same or a new task id. Explain remaining requirements for human review.',
      completionRule: 'Every affected component task needs either a reuse record, a concrete change draft (uncoded allowed), or a specific unresolved reason. A successful tool call does not establish plan completion.'
    }
  }
}

export function componentReferenceNode(line: EngineeringLine, parameterKeys: string[] = []) {
  const parameterFields = new Set(parameterKeys.flatMap(key => [key, `${key}_unit`]))
  return { key: line.key, parentKey: line.parentKey, materialNo: line.materialNo, name: line.name,
    quantity: line.quantity, unit: line.unit, status: line.status,
    attributes: { ...componentAttributes(line.attributes), ...Object.fromEntries(Object.entries(line.attributes).filter(([key]) => parameterFields.has(key))) },
    objectClassRef: line.attributes['objectClassRef'], componentRole: line.attributes['componentRole'] }
}

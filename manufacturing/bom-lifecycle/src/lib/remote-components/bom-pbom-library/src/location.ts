import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { PbomReturnTarget } from '../../bom-lifecycle-flow/src/navigation'
export type PbomSection = 'overview' | 'library'
export type PbomTab = 'structure' | 'features' | 'source' | 'match'
export interface PbomLocation { selectionId: string; section: PbomSection; tab: PbomTab; returnTo?: PbomReturnTarget }
export function pbomLocation(query: JsonObject): PbomLocation {
  const value = query['parameters']
  const parameters = value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  const selectionId = typeof query['selectionId'] === 'string' ? query['selectionId'] : ''
  const section = parameters?.['section'] === 'overview' ? 'overview' : parameters?.['section'] === 'library' || selectionId ? 'library' : 'overview'
  const tab = parameters?.['tab'] === 'match' ? 'match' : parameters?.['tab'] === 'features' ? 'features' : parameters?.['tab'] === 'source' ? 'source' : 'structure'
  const read = (key: string) => typeof parameters?.[key] === 'string' ? String(parameters[key]).trim() : ''
  const viewKey = read('returnViewKey'), caseId = read('returnCaseId'), productLineId = read('returnProductLineId'), candidateId = read('returnCandidateId')
  const validReturn = ['contract','sales_order','technical_notice'].some(kind => viewKey === `bom_lifecycle_${kind}_bom_studio`) && caseId && productLineId && candidateId
  return { selectionId, section, tab, ...(validReturn ? { returnTo: { viewKey, caseId, productLineId, candidateId } } : {}) }
}
export function samePbomLocation(a: PbomLocation, b: PbomLocation) { return a.selectionId === b.selectionId && a.section === b.section && a.tab === b.tab && JSON.stringify(a.returnTo) === JSON.stringify(b.returnTo) }
export function pbomLocationQuery(location: PbomLocation): JsonObject {
  const target = location.returnTo
  return { selectionId: location.selectionId, parameters: { section: location.section, tab: location.tab, ...(target ? { returnViewKey: target.viewKey, returnCaseId: target.caseId, returnProductLineId: target.productLineId, returnCandidateId: target.candidateId } : {}) } }
}

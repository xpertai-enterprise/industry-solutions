import { projectDocumentProducts } from './document-flow-projection'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import { LifecycleSourceDocumentEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { assertDocumentAuthority, assertDocumentExecution } from './document-bom.store'
import type { DocumentActor } from './contracts'

jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
const document = Object.assign(new DocumentBomCaseEntity(), { kind: 'sales_order', productsConfirmed: true })
const sources = [Object.assign(new LifecycleSourceDocumentEntity(), { status: 'recognized' })]
const product = (id: string, phase: LifecycleCaseProductEntity['phase'], artifacts: LifecycleCaseProductEntity['artifacts'], blockers: string[] = []) => Object.assign(new LifecycleCaseProductEntity(), { id, lineNo: id, phase, artifacts, blockers })

describe('product-scoped document workflow', () => {
  it('keeps another product actionable when one has no eligible BOM', () => {
    const flow = projectDocumentProducts(document, [product('line1', 'features_confirmed', { features: 'f1', match: 'm1' }, ['no_eligible_pbom']), product('line2', 'features_confirmed', { features: 'f2' })], sources, [])
    expect(flow.nodes['product-pbom-match']).toMatchObject({ status: 'ready', total: 2, completed: 0, blocked: 1, nextProductLineId: 'line2' })
    expect(flow.nodes['case-complete'].status).not.toBe('completed')
    expect(flow.nodes['product-change-review'].status).toBe('not_started')
  })
  it('completes a mixed reused and locked manifest without generating a BOM for reuse', () => {
    const flow = projectDocumentProducts(document, [product('line1', 'reused', { features: 'f1', match: 'm1', reuse: 'r1' }), product('line2', 'locked', { features: 'f2', match: 'm2', bom: 'b2' })], sources, [])
    expect(flow.nodes['case-complete']).toMatchObject({ status: 'completed', completed: 2, total: 2 })
    expect(flow.nodes['product-bom-lock']).toMatchObject({ status: 'completed', completed: 2 })
  })
  it('ignores obsolete material requests after a product is reworked', () => {
    const line = product('line1', 'bom_draft', { bom: 'current-artifact' })
    const artifact = Object.assign(new DocumentBomArtifactEntity(), { id: 'current-artifact', productLineId: line.id, payload: { technicalBomId: 'current-bom' } })
    const requests = [Object.assign(new MaterialCreationRequestEntity(), { productLineId: line.id, technicalBomId: 'old-bom', status: 'pending' })]
    expect(projectDocumentProducts(document, [line], sources, requests, [artifact]).nodes['product-bom-lock'].status).toBe('ready')
    requests.push(Object.assign(new MaterialCreationRequestEntity(), { productLineId: line.id, technicalBomId: 'current-bom', status: 'pending' }))
    expect(projectDocumentProducts(document, [line], sources, requests, [artifact]).nodes['product-bom-lock'].status).toBe('not_started')
  })
  it('does not complete an empty product manifest' , () => {
    expect(projectDocumentProducts(document, [], sources, []).nodes['case-complete'].status).toBe('not_started')
  })
})

describe('document action authority', () => {
  const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_BomEngineer', surface: 'agent', features: ['bom_lifecycle.document_engineering'] }
  it('rejects tool writes to another product, Case, or stage', () => {
    const scoped = { ...actor, execution: { caseId: 'case', productLineId: 'product', nodeKey: 'product-features', operationId: 'execution-operation' } }
    const input = { caseId: 'case', productLineId: 'product', expectedRevision: 1, operationId: 'mutation-operation' }
    expect(() => assertDocumentExecution(scoped, 'put_feature', input)).not.toThrow()
    expect(() => assertDocumentExecution(scoped, 'put_feature', { ...input, productLineId: 'foreign' })).toThrow('exact Case and product')
    expect(() => assertDocumentExecution(scoped, 'put_feature', { ...input, caseId: 'foreign' })).toThrow('exact Case and product')
    expect(() => assertDocumentExecution(scoped, 'compile_plan', input)).toThrow('not allowed')
    expect(() => assertDocumentExecution(actor, 'put_feature', input)).toThrow('exact Case and product')
  })
  it('requires both role ownership and capability, with human decisions absent from Agents', () => {
    expect(() => assertDocumentAuthority(actor, 'compile_plan')).not.toThrow()
    for (const action of ['confirm_features', 'approve_change_plan', 'confirm_reuse', 'lock_bom']) expect(() => assertDocumentAuthority(actor, action)).toThrow('authenticated human')
    expect(() => assertDocumentAuthority({ ...actor, features: [] }, 'compile_plan')).toThrow('does not own')
    expect(() => assertDocumentAuthority({ ...actor, agentKey: 'Agent_InquiryEngineer' }, 'compile_plan')).toThrow('does not own')
    expect(() => assertDocumentAuthority({ ...actor, agentKey: 'Agent_LifecycleOrchestrator' }, 'compile_plan')).toThrow('does not own')
    expect(() => assertDocumentAuthority({ ...actor, surface: 'view', agentKey: 'Agent_LifecycleOrchestrator' }, 'lock_bom')).not.toThrow()
  })
})

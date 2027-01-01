import type { BomEvolutionOutboxService } from '../../evolution/bom-evolution-outbox.service'
jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => Object.freeze({ id }), pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import type { RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import type { EntityManager } from 'typeorm'
import { FeatureGapService, assertEngineeringGapsClosed, reconcileOptionalAbsences, confirmAdoptedRequirements } from './feature-gap.service'
import { ProductRequirementGapEntity } from './entities'
import { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { DocumentBomArtifactEntity, DocumentBomSourceSnapshotEntity } from '../runtime/document-bom.entities'
import { documentPayload, type DocumentBomStore, type DocumentTransaction } from '../runtime/document-bom.store'
import type { DocumentActor } from '../runtime/contracts'
import { featureGapSchema } from './contracts'
import { emptySuperBomModel, upsertSuperBomFeature, superBomFeatureSchema } from '../../domain/super-bom-model'

function harness() {
  const actor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'reviewer' }, agentKey: 'Agent_LifecycleOrchestrator', surface: 'view', features: [] } as DocumentActor
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap', caseId: 'case', productLineId: 'product', contextArtifactId: 'context', status: 'open', input: featureGapSchema.parse({ label: 'Automotive motor delivery documents', category: 'business_info', engineeringImpact: false, value: 'two copies', explanation: 'Source delivery clause', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'CH-1', quote: 'two copies' }] }) })
  const source = { id: '11111111-1111-4111-8111-111111111111', snapshotRevision: 'R1', status: 'recognized' }
  const chunk = { id: 'CH-1', text: 'Delivery: two copies' }
  const duplicates: ProductRequirementGapEntity[] = []
  const save = jest.fn(async (value: unknown) => value)
  const manager = { getRepository: (entity: unknown) => {
    if (entity === ProductRequirementGapEntity) return { findOneByOrFail: async (where: { caseId: string; productLineId: string }) => { if (where.caseId !== gap.caseId || where.productLineId !== gap.productLineId) throw new Error('scoped gap not found'); return gap }, find: async () => [gap, ...duplicates], save }
    if (entity === DocumentBomArtifactEntity) return { findOneByOrFail: async () => ({ payload: documentPayload({ model, versionId: '22222222-2222-4222-8222-222222222222', familyId: '33333333-3333-4333-8333-333333333333', version: '1', contentHash: 'test-model-hash' }) }) }
    if (entity === LifecycleSourceDocumentEntity) return { findOne: async () => source, find: async () => [source] }
    if (entity === DocumentBomSourceSnapshotEntity) return { findOne: async () => ({ snapshot: { chunks: [chunk] } }) }
    throw new Error('Unexpected repository')
  } } as unknown as EntityManager
  const tx = { actor, manager, caseEntity: { id: 'case' }, documentCase: { productsConfirmed: true }, product: { id: 'product', caseId: 'case', artifacts: { context: 'context' } } } as DocumentTransaction
  const model = emptySuperBomModel()
  const store = { mutate: async (_actor: unknown, _action: string, _input: unknown, work: (tx: DocumentTransaction) => Promise<unknown>) => work(tx), requireArtifact: async () => ({ payload: documentPayload({ model, versionId: '22222222-2222-4222-8222-222222222222', familyId: '33333333-3333-4333-8333-333333333333', version: '1', contentHash: 'test-model-hash' }) }) } as unknown as DocumentBomStore
  const append = jest.fn(async (_manager: EntityManager, _input: Parameters<BomEvolutionOutboxService['append']>[1]) => ({ id: 'rule-feedback-event' }))
  const service = new FeatureGapService(store, {} as RuntimeCapabilityRegistry, { append } as unknown as BomEvolutionOutboxService)
  const input = { caseId: 'case', productLineId: 'product', gapId: 'gap', expectedRevision: 1, operationId: 'review', reason: 'Human review of delivery scope, not proof of fulfilled obligations' }
  return { actor, gap, source, chunk, save, tx, service, input, model, duplicates, append }
}

function mappedAutomotiveRequirement() {
  const h = harness()
  h.model.requirementCategories = [{ code: 'electrical', name: '汽车电机电气性能', position: 0, evidenceIds: [] }]
  upsertSuperBomFeature(h.model, superBomFeatureSchema.parse({ key: 'efficiency_class', name: '汽车电机能效等级', valueType: 'enum', options: [{ value: 'IE3' }], ownerKind: 'root', ownerRef: 'root', definitionRef: 'efficiency_class', definitionRevision: 1, revision: 1, categoryKey: 'electrical', purposes: ['display'], requirementCategoryCode: 'electrical' }))
  h.chunk.text = 'Automotive motor efficiency class: IE3.'
  const evidence = [{ sourceId: h.source.id, sourceRevision: 'R1', chunkId: h.chunk.id, quote: h.chunk.text }]
  h.gap.input = featureGapSchema.parse({ category: 'alias', featureKey: 'efficiency_class', label: '汽车电机能效等级 IE3', value: 'IE3', explanation: '已有汽车电机能效字段', evidence })
  Object.assign(h.tx.product!, { input: { lineNo: '1', name: '汽车电动机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: '台', sourceReferences: evidence }, observations: [{ featureKey: 'efficiency_class', value: 'IE3', confidence: 0.9, evidence }] })
  return h
}

it('rejects a duplicate binding-rule proposal when this exact current clause already produced the feature value', async () => {
  const h = mappedAutomotiveRequirement(), artifact = jest.fn()
  h.service.store.artifact = artifact
  await expect(h.service.submitRuleFeedback(h.actor, h.input)).rejects.toMatchObject({ code: 'requirement_already_mapped' })
  expect(artifact).not.toHaveBeenCalled()
  expect(h.append).not.toHaveBeenCalled()
  expect(h.gap.status).toBe('open')
})
it('confirms an existing mapping only through human feature confirmation with exact matching clause evidence', async () => {
  const h = mappedAutomotiveRequirement()
  await confirmAdoptedRequirements(h.tx)
  expect(h.gap.status).toBe('adopted')
  expect(h.gap.resolvedById).toBe('reviewer')
  const other = mappedAutomotiveRequirement()
  other.tx.product!.observations[0].evidence = [{ ...other.gap.input.evidence[0], quote: 'Another automotive clause: IE3.' }]
  await confirmAdoptedRequirements(other.tx)
  expect(other.gap.status).toBe('open')
  expect(other.save).not.toHaveBeenCalled()
})
it('does not block technical BOM completion while a feature draft is still unpublished', async () => {
  const h = harness()
  h.gap.input = featureGapSchema.parse({ ...h.gap.input, category: 'new_feature', engineeringImpact: true, label: '包装标准要求' })
  h.gap.status = 'proposed'
  h.gap.requestId = 'draft-request'
  await expect(assertEngineeringGapsClosed(h.tx)).resolves.toEqual([])
  h.gap.input = featureGapSchema.parse({ ...h.gap.input, category: 'enum_extension', label: '电机颜色要求' })
  await expect(assertEngineeringGapsClosed(h.tx)).resolves.toEqual([])
})
it('blocks unresolved business suggestions even if an old Agent marked them non-engineering', async () => {
  await expect(assertEngineeringGapsClosed(harness().tx)).rejects.toThrow('Automotive motor delivery documents')
})
it('records an explicit non-BOM review while retaining source evidence', async () => {
  const h = harness(), evidence = JSON.stringify(h.gap.input.evidence)
  await h.service.dismiss(h.actor, h.input)
  expect(h.gap.status).toBe('dismissed'); expect(h.gap.resolvedById).toBe('reviewer')
  expect(h.gap.resolutionReason).toBe(h.input.reason); expect(JSON.stringify(h.gap.input.evidence)).toBe(evidence)
})
it.each(['new_feature', 'structure_change'])('cannot dismiss a %s requirement as business information', async (category) => {
  const h = harness(); h.gap.input = featureGapSchema.parse({ ...h.gap.input, category })
  await expect(h.service.dismiss(h.actor, h.input)).rejects.toThrow('feature and structural gaps')
  expect(h.save).not.toHaveBeenCalled()
})
it('rejects stale source evidence before human classification can close a requirement', async () => {
  const h = harness(); h.source.snapshotRevision = 'R2'
  await expect(h.service.dismiss(h.actor, h.input)).rejects.toThrow('current readable source revision')
  expect(h.save).not.toHaveBeenCalled()
})
it('corrects a business suggestion into an engineering requirement with an audit reason', async () => {
  const h = harness(); await h.service.promote(h.actor, h.input)
  expect(h.gap.input.category).toBe('new_feature'); expect(h.gap.input.engineeringImpact).toBe(true)
  expect(h.gap.resolutionReason).toContain('Human classification correction')
})
it('rejects a cross-product classification action', async () => {
  const h = harness(); h.gap.productLineId = 'other-product'
  await expect(h.service.promote(h.actor, h.input)).rejects.toThrow('scoped gap not found')
  expect(h.save).not.toHaveBeenCalled()
})

it('rejects a different gap at the domain boundary before reading or proposing', async () => {
  const repository = jest.fn()
  const service = new FeatureGapService({ dataSource: { getRepository: repository } } as unknown as DocumentBomStore, {} as RuntimeCapabilityRegistry, {} as BomEvolutionOutboxService)
  const actor: DocumentActor = { ...harness().actor, surface: 'agent', agentKey: 'Agent_BaseDataAdministrator', execution: { caseId: 'case', productLineId: 'product', nodeKey: 'feature-model-draft', operationId: 'bound-gap' } }
  await expect(service.context(actor, 'other-gap')).rejects.toMatchObject({ code: 'document_execution_scope_mismatch' })
  expect(repository).not.toHaveBeenCalled()
})

it.each(['caseId', 'productLineId', 'tenantId', 'organizationId'])('looks up the bound gap in the authenticated %s scope', async (field) => {
  const actor: DocumentActor = { ...harness().actor, surface: 'agent', agentKey: 'Agent_BaseDataAdministrator', execution: { caseId: 'case', productLineId: 'product', nodeKey: 'feature-model-draft', operationId: 'bound-gap' } }
  const findOneBy = jest.fn(async () => null)
  const service = new FeatureGapService({ dataSource: { getRepository: () => ({ findOneBy }) } } as unknown as DocumentBomStore, {} as RuntimeCapabilityRegistry, {} as BomEvolutionOutboxService)
  await expect(service.context(actor, 'bound-gap')).rejects.toMatchObject({ code: 'product_gap_not_found' })
  const expected = { caseId: 'case', productLineId: 'product', tenantId: 'tenant', organizationId: 'org' }
  expect(findOneBy).toHaveBeenCalledWith(expect.objectContaining({ id: 'bound-gap', [field]: expected[field as keyof typeof expected] }))
})

import { structuralGapCovered } from './feature-gap.service'
import { engineeringPlanSchema } from '../runtime/engineering'
it('closes structural gaps only through a valid explicit plan covering the same source clause', async () => {
  const h = harness(); h.gap.input.category = 'structure_change'
  const plan = engineeringPlanSchema.parse({ evaluationComplete: true, blockers: [], operations: [{ id: 'add-seal', type: 'add_component', targetNodeKey: 'root', materialName: 'Automotive motor seal', quantity: 1, unit: 'EA', status: 'pending', origin: 'explicit_clause', evidence: h.gap.input.evidence }] })
  expect(structuralGapCovered(h.gap, plan)).toBe(true)
  expect(structuralGapCovered(h.gap, { ...plan, blockers: ['unknown_target'] })).toBe(false)
  expect(structuralGapCovered(h.gap, { ...plan, operations: [{ ...plan.operations[0], evidence: [{ ...h.gap.input.evidence[0], quote: 'Unrelated clause in the same chunk' }] }] })).toBe(false)
  expect(structuralGapCovered(h.gap, { ...plan, operations: [{ ...plan.operations[0], origin: 'feature_delta' }] })).toBe(false)
  await expect(assertEngineeringGapsClosed(h.tx, plan)).resolves.toEqual([h.gap])
  h.gap.status = 'resolved'; h.gap.resolutionArtifactId = 'approved-plan'; h.tx.product!.artifacts.plan = 'approved-plan'
  await expect(assertEngineeringGapsClosed(h.tx)).resolves.toEqual([])
  h.tx.product!.artifacts.plan = 'new-draft'
  await expect(assertEngineeringGapsClosed(h.tx)).rejects.toThrow('Automotive motor delivery documents')
})

it('reconciles legacy optional null requirements without losing source or failed draft history', async () => {
  const h = harness()
  const optional = emptySuperBomModel()
  optional.requirementCategories.push({ code: 'engineering', name: 'Automotive engineering', position: 0, evidenceIds: [] })
  upsertSuperBomFeature(optional, superBomFeatureSchema.parse({ key: 'lead_count', revision: 1, purposes: ['configuration_input'], definitionRef: 'lead_count', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', name: 'Automotive lead count', categoryKey: 'engineering', requirementCategoryCode: 'engineering', valueType: 'number', required: false }))
  Object.assign(h.model, documentPayload(optional))
  h.gap.input = { ...h.gap.input, featureKey: 'lead_count', category: 'alias', value: null, engineeringImpact: true }
  h.gap.status = 'proposed'; h.gap.requestId = 'failed-draft'
  const evidence = JSON.stringify(h.gap.input.evidence)
  await expect(assertEngineeringGapsClosed(h.tx)).resolves.toEqual([])
  await reconcileOptionalAbsences(h.tx)
  expect(h.gap.status).toBe('dismissed')
  expect(h.gap.resolutionReason).toBe('optional_feature_absent')
  expect(h.gap.requestId).toBe('failed-draft')
  expect(JSON.stringify(h.gap.input.evidence)).toBe(evidence)
  expect(h.save).toHaveBeenCalledTimes(1)
})

it('covers an explicit retention clause only with a complete, verified v2 original-component reuse record', () => {
  const h = harness(); h.gap.input.category = 'structure_change'
  const component = {
    schemaVersion: 2, id: 'retain-front', title: 'Retain front bearing', searchId: '00000000-0000-4000-8000-000000000001',
    matchId: '00000000-0000-4000-8000-000000000002', featuresId: '00000000-0000-4000-8000-000000000003',
    type: 'reuse_component', targetNodeKey: 'front', materialName: 'Front bearing', quantity: 1, unit: 'EA', baseline: 'verified_present',
    rationale: 'Original bearing passes confirmed constraints', unresolved: [], evidence: h.gap.input.evidence,
    featureKeys: ['front-request'], requirements: { 'front-request': 10 }, catalogStatus: 'available', createdAt: '2026-01-01',
    structureDecision: { type: 'reuse_component', status: 'determined', reasons: [] },
    materialDecision: { status: 'existing_material_available', reasons: [], evaluated: 1, total: 1, compatible: 1, unknown: 0, complete: true, coverage: [] },
    originalComponent: { nodeKey: 'front', materialNo: 'AUTO-B', name: 'Front bearing', quantity: 1, unit: 'EA', attributes: { bore: 10 } },
    candidate: { id: 'reference:front', materialNo: 'AUTO-B', name: 'Front bearing', unit: 'EA', source: 'reference', attributes: { bore: 10 }, checks: [], status: 'compatible' }
  }
  const plan = engineeringPlanSchema.parse({ evaluationComplete: true, blockers: [], operations: [], componentChanges: [component] })
  expect(structuralGapCovered(h.gap, plan)).toBe(true)
  for (const patch of [{ schemaVersion: undefined }, { withdrawn: true }, { baseline: 'unknown' }, { quantity: 2 }, { unresolved: ['Unknown fit'] }, { candidate: { ...component.candidate, status: 'needs_verification' } }, { evidence: [{ ...h.gap.input.evidence[0], quote: 'Another clause' }] }]) {
    expect(structuralGapCovered(h.gap, engineeringPlanSchema.parse({ ...plan, componentChanges: [{ ...component, ...patch }] }))).toBe(false)
  }
})

it('reviews all equivalent legacy business clauses together and preserves their IDs and evidence', async () => {
  const h = harness()
  const duplicate = Object.assign(new ProductRequirementGapEntity(), h.gap, { id: 'duplicate', input: { ...h.gap.input } })
  const different = Object.assign(new ProductRequirementGapEntity(), h.gap, { id: 'different', input: { ...h.gap.input, value: 'three copies' } })
  h.duplicates.push(duplicate, different)
  const receipt = await h.service.dismiss(h.actor, h.input)
  expect(receipt.dismissedGapIds).toEqual(['gap', 'duplicate'])
  expect(duplicate.status).toBe('dismissed')
  expect(duplicate.resolvedById).toBe(h.actor.scope.userId)
  expect(different.status).toBe('open')
  expect(h.save).toHaveBeenCalledTimes(2)
})

it('covers repeated occurrences of the same structural clause without requiring duplicate plan operations', () => {
  const h = harness()
  h.gap.input.category = 'structure_change'
  const original = h.gap.input.evidence[0]
  h.gap.input.evidence.push({ ...original, chunkId: 'repeated-clause' })
  const plan = engineeringPlanSchema.parse({ evaluationComplete: true, blockers: [], operations: [{ id: 'add-seal', type: 'add_component', targetNodeKey: 'root', materialName: 'Automotive motor seal', quantity: 1, unit: 'EA', status: 'pending', origin: 'explicit_clause', evidence: [original] }] })
  expect(structuralGapCovered(h.gap, plan)).toBe(true)
  h.gap.input.evidence[1].quote = 'A separate automotive option requires three copies'
  expect(structuralGapCovered(h.gap, plan)).toBe(false)
})

it('does not submit a business clause to a rule provider or publish a rule', async () => {
  const h = harness()
  await expect(h.service.submitRuleFeedback(h.actor, h.input)).rejects.toThrow('current binding or normalization')
  expect(h.save).not.toHaveBeenCalled()
})
it('rejects feedback from a superseded product context', async () => {
  const h = harness()
  h.gap.input.category = 'alias'; h.gap.contextArtifactId = 'old-context'
  await expect(h.service.submitRuleFeedback(h.actor, h.input)).rejects.toThrow('current binding or normalization')
})
it('requires a versioned rule baseline rather than inventing one for feedback', async () => {
  const h = harness(); h.gap.input.category = 'normalization'
  await expect(h.service.submitRuleFeedback(h.actor, h.input)).rejects.toThrow('Initialize the application rules')
})

it('queues attributed rule feedback through the existing learning gate without exposing raw clauses or changing the product', async () => {
  const h = harness(); h.gap.input.category = 'alias'; h.gap.input.featureKey = 'power'
  const previous = await h.service.store.requireArtifact(h.tx, 'context', 'context')
  const context = { ...previous.payload, evolution: { executionId: 'extraction', bundleId: 'bundle', bundleHash: 'hash', bindings: [],
    normalization: { kind: 'bom.normalization_policy', schemaVersion: '1.0.0', booleanTrueAliases: [], booleanFalseAliases: [], unitMappings: [], enumMatch: 'normalized_exact', unknownUnitPolicy: 'reject', riskLevel: 'high' },
    versions: [{ targetId: 'bom.feature_binding', versionId: 'rule-v1', artifactHash: 'rule-hash' }], assignments: [] } }
  jest.spyOn(h.service.store, 'requireArtifact').mockResolvedValue(Object.assign(new DocumentBomArtifactEntity(), { payload: context }))
  const artifact = jest.fn(async () => Object.assign(new DocumentBomArtifactEntity(), { id: 'feedback-audit' }))
  h.service.store.artifact = artifact
  const before = JSON.stringify(h.tx.product)
  await expect(h.service.submitRuleFeedback(h.actor, h.input)).resolves.toMatchObject({ status: 'rule_feedback_submitted' })
  expect(artifact).toHaveBeenCalledWith(h.tx, 'rule_feedback', expect.objectContaining({ reason: h.input.reason, proposal: h.gap.input }))
  const event = h.append.mock.calls[0][1].event
  expect(event).toMatchObject({ targetId: 'bom.feature_binding', capabilityVersionBundleId: 'bundle', classification: 'confidential', redactionStatus: 'redacted', trustLevel: 'L2' })
  expect(event.finalOutcomeSummary).toContain('bom-artifact:feedback-audit')
  expect(JSON.stringify(event)).not.toContain(h.input.reason)
  expect(JSON.stringify(event)).not.toContain(h.gap.input.evidence[0].quote)
  expect(h.gap.status).toBe('open')
  expect(JSON.stringify(h.tx.product)).toBe(before)
})

it.each([['付款方式', '付款方式：银行转账'], ['发票类型', '开具增值税专用发票，税率13%'], ['付款条件', '合同签订后30天内支付100%'], ['Payment terms', 'Payment by bank transfer']])(
  'keeps an evidenced %s reference open without blocking engineering or inventing a review', async (label, quote) => {
    const h = harness()
    h.chunk.text = quote
    h.gap.input = { ...h.gap.input, label, value: quote, engineeringImpact: true,
      evidence: [{ ...h.gap.input.evidence[0], quote }] }
    await expect(assertEngineeringGapsClosed(h.tx)).resolves.toEqual([])
    expect(h.gap.status).toBe('open')
    expect(h.save).not.toHaveBeenCalled()
    h.gap.input.unit = 'kW'
    await expect(assertEngineeringGapsClosed(h.tx)).rejects.toThrow(label)
    delete h.gap.input.unit
    h.chunk.text = 'other evidence'
    await expect(assertEngineeringGapsClosed(h.tx)).rejects.toThrow()
  }
)

it.each(['付款前随货附合格证', '付款方式：定制木箱包装', '发票及交付清单', '付款条件待确认', '发票注明电压380V'])(
  'still requires review for a mixed or uncertain clause %s', async quote => {
    const h = harness()
    h.chunk.text = quote
    h.gap.input = { ...h.gap.input, label: '付款及发票', value: quote, evidence: [{ ...h.gap.input.evidence[0], quote }] }
    await expect(assertEngineeringGapsClosed(h.tx)).rejects.toThrow('付款及发票')
  }
)

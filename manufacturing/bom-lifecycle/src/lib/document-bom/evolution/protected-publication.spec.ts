import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import type { EntityManager } from 'typeorm'
import { SuperBomService } from '../../application/capabilities/master-data/super-bom.service'
import { SuperBomFamilyEntity, SuperBomVersionEntity } from '../../infrastructure/entities'
import { FeatureChangeRequestEntity } from './entities'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { superBomContentHash } from './feature-candidate'

function fixture() {
  const evidence = { id: 'test', sourceType: 'human', sourceBlockIds: [], evidenceText: 'Maintained automotive test definition, not production data' }
  const model = parseSuperBomModel(superBomFixture({ sourceEvidence: [evidence], requirementCategories: [{ code: 'motor', name: 'Motor' }], features: [{revision: 1, categoryKey: 'motor', purposes: ['display'], definitionRef: 'cooling', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'cooling', name: 'Cooling', valueType: 'string', requirementCategoryCode: 'motor', evidenceIds: ['test'] }], featureBindings: [], nodes: [{ nodeKey: 'ROOT', nodeType: 'assembly', description: 'Automotive motor', quantity: 1, unit: 'SET', evidenceIds: ['test'] }], rules: [] }))
  const draft = { id: 'draft', version: '1.1', familyId: 'family', baseVersionId: 'base', status: 'draft', revision: 2, model, evolutionRequestId: 'request', contentHash: '' }
  const base = { id: 'base', version: '1.0', familyId: 'family', status: 'published', contentHash: 'BASE' }
  const retired = { id: 'retired', version: '0.9', familyId: 'family', status: 'retired' }
  const family = { id: 'family', activeVersionId: 'base', status: 'active' }
  const hash = superBomContentHash(model)
  const request = { id: 'request', status: 'tested', draftVersionId: 'draft', draftRevision: 2, draftHash: hash, candidateHash: 'PROPOSAL', baselineHash: 'BASE', approval: { approvalId: 'APPROVAL', decision: 'approved', candidateHash: hash, evaluationRunId: 'EVAL' }, evaluation: { passed: true, candidateHash: hash, runId: 'EVAL' } }
  const saves = jest.fn(async (value: unknown) => value)
  const repository = { find: async () => [draft, base, retired], findOneByOrFail: async ({ id }: { id: string }) => id === 'draft' ? draft : base, findOneOrFail: async () => draft, save: saves, update: jest.fn(async (where: { familyId: string; status: string }, values: { status: string }) => { for (const row of [base, retired]) if (row.familyId === where.familyId && row.status === where.status) row.status = values.status }) }
  const manager = { getRepository: (entity: unknown) => entity === SuperBomVersionEntity ? repository : entity === SuperBomFamilyEntity ? { findOneOrFail: async () => family, save: saves } : entity === FeatureChangeRequestEntity ? { findOneBy: async () => request } : undefined } as unknown as EntityManager
  const service = new SuperBomService({} as never, {} as never)
  const publish = () => service.publishInTransaction(manager, {}, draft.id, 2, { requestId: request.id, approvalId: 'APPROVAL', candidateHash: 'PROPOSAL' })
  return { publish, request, base, retired, family, draft, saves }
}
it('publishes only the exact tested draft and supersedes only the active baseline', async () => {
  const h = fixture(); await h.publish()
  expect(h.draft.status).toBe('published'); expect(h.base.status).toBe('superseded'); expect(h.retired.status).toBe('retired')
  expect(h.family.activeVersionId).toBe('draft')
})
it.each(['candidate', 'approval', 'evaluation', 'withdrawn', 'revision', 'baseline'])('rejects %s changes below all publication tools', async (condition) => {
  const h = fixture()
  if (condition === 'candidate') h.draft.model.featureDefinitions[0].name = 'Changed after evaluation'
  if (condition === 'approval') h.request.approval.candidateHash = 'OLD-HASH'
  if (condition === 'evaluation') h.request.evaluation.passed = false
  if (condition === 'withdrawn') h.request.status = 'withdrawn'
  if (condition === 'revision') h.draft.revision++
  if (condition === 'baseline') h.family.activeVersionId = 'concurrent-publication'
  await expect(h.publish()).rejects.toThrow()
  expect(h.saves).not.toHaveBeenCalled(); expect(h.base.status).toBe('published')
})

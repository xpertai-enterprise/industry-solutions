import { investigationExecutionSchema } from './investigation-execution'

const execution = { caseId: '00000000-0000-4000-8000-000000000001', productLineId: '00000000-0000-4000-8000-000000000002', operationId: 'automotive-investigation', nodeKey: 'product-feature-investigation' }
const gapId = '00000000-0000-4000-8000-000000000003'

it('accepts exactly one gap or feature while preserving conflict-specific scope', () => {
  for (const target of [{ gapId }, { featureKey: 'rated_power' }]) expect(investigationExecutionSchema.safeParse({ ...execution, ...target }).success).toBe(true)
  for (const target of [{}, { gapId: 'invalid' }, { gapId, featureKey: 'rated_power' }, { gapId, nodeKey: 'product-feature-conflict' }]) expect(investigationExecutionSchema.safeParse({ ...execution, ...target }).success).toBe(false)
  expect(investigationExecutionSchema.safeParse({ ...execution, nodeKey: 'product-feature-conflict', featureKey: 'rated_power' }).success).toBe(true)
})

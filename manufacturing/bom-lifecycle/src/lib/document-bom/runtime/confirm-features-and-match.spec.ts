jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  PluginJobProcessor: () => () => undefined }))

import { confirmFeaturesAndMatch } from './confirm-features-and-match'
import type { DocumentActor, DocumentMutation, DocumentMutationReceipt } from './contracts'

const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' },
  agentKey: 'Agent_BomEngineer', surface: 'view', features: ['bom_lifecycle.document_engineering'] }
const input: DocumentMutation = { caseId: 'case-1', productLineId: 'product-1', expectedRevision: 3, operationId: 'confirm-operation' }
const confirmed: DocumentMutationReceipt = { ...input, revision: 4, caseRevision: 8, status: 'features_confirmed', artifactId: 'features-1', blockers: [] }

it('automatically generates candidates for exactly the confirmed product version without adopting a reference', async () => {
  const products = { confirmFeatures: jest.fn(async () => confirmed) }
  const engineering = { status: jest.fn(), matchConfirmed: jest.fn(async () => ({ ...confirmed, revision: 5, caseRevision: 9, status: 'candidates_ready', artifactId: 'search-1' })) }
  expect(await confirmFeaturesAndMatch(products, engineering, actor, input)).toMatchObject({
    artifactId: 'features-1', revision: 5, caseRevision: 9, candidateStatus: 'ready', candidateArtifactId: 'search-1' })
  expect(engineering.matchConfirmed).toHaveBeenCalledWith(actor, confirmed)
  const first = engineering.matchConfirmed.mock.calls[0][1]
  await confirmFeaturesAndMatch(products, engineering, actor, input)
  expect(engineering.matchConfirmed.mock.calls[1][1]).toEqual(first)
})

it('keeps the successful confirmation when candidate generation fails', async () => {
  const products = { confirmFeatures: jest.fn(async () => confirmed) }
  const engineering = { status: jest.fn(async () => ({ status: 'failed' as const, featuresId: 'features-1', message: 'PBOM catalog unavailable' })), matchConfirmed: jest.fn(async () => { throw new Error('PBOM catalog unavailable') }) }
  expect(await confirmFeaturesAndMatch(products, engineering, actor, input)).toMatchObject({ artifactId: 'features-1',
    revision: 4, status: 'features_confirmed', candidateStatus: 'failed', candidateMessage: 'PBOM catalog unavailable' })
  expect(products.confirmFeatures).toHaveBeenCalledTimes(1)
})

it('does not match when confirmation itself fails', async () => {
  const products = { confirmFeatures: jest.fn(async (): Promise<DocumentMutationReceipt> => { throw new Error('missing evidence') }) }
  const engineering = { status: jest.fn(), matchConfirmed: jest.fn(async () => confirmed) }
  await expect(confirmFeaturesAndMatch(products, engineering, actor, input)).rejects.toThrow('missing evidence')
  expect(engineering.matchConfirmed).not.toHaveBeenCalled()
})

it('reports pending recovery instead of final failure after a transient matching error', async () => {
  const engineering = { matchConfirmed: jest.fn(async () => { throw new Error('connection lost') }),
    status: jest.fn(async () => ({ status: 'pending' as const, featuresId: 'features-1' })) }
  await expect(confirmFeaturesAndMatch({ confirmFeatures: async () => confirmed }, engineering, actor, input))
    .resolves.toMatchObject({ status: 'features_confirmed', candidateStatus: 'pending' })
})

it.each(['unreadable', 'another-version'])('preserves confirmation without claiming failure when status is %s', async kind => {
  const engineering = { matchConfirmed: jest.fn(async () => { throw new Error('connection lost') }),
    status: jest.fn(async () => {
      if (kind === 'unreadable') throw new Error('status connection lost')
      return { status: 'ready' as const, featuresId: 'features-2', candidateArtifactId: 'search-2' }
    }) }
  const receipt = await confirmFeaturesAndMatch({ confirmFeatures: async () => confirmed }, engineering, actor, input)
  expect(receipt).toMatchObject({ artifactId: 'features-1', candidateStatus: 'unknown' })
  expect(receipt).not.toHaveProperty('candidateArtifactId')
})

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  PluginJobProcessor: () => () => undefined, createRuntimeCapability: (id: string) => ({ id })
}))

import type { DocumentActor, DocumentMutationReceipt } from './contracts'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentProductService } from './document-product.service'
import { DocumentRuntimeService } from './document-runtime.service'
import { DocumentSourceService } from './document-source.service'
import { ReferenceMatchRecoveryService } from './reference-match-recovery.service'

const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' },
  agentKey: 'Agent_BomEngineer', surface: 'view', features: ['bom_lifecycle.document_engineering'] }
const input = { caseId: '10000000-0000-4000-8000-000000000001', productLineId: '20000000-0000-4000-8000-000000000001',
  expectedRevision: 3, operationId: 'confirm-operation' }
const confirmed: DocumentMutationReceipt = { ...input, revision: 4, caseRevision: 8, status: 'features_confirmed', artifactId: 'features-1', blockers: [] }

function commands() {
  const products = new DocumentProductService(undefined!, undefined!, undefined!)
  const engineering = new DocumentEngineeringService(undefined!)
  const sources = new DocumentSourceService(undefined!, undefined!, undefined!)
  const recovery = new ReferenceMatchRecoveryService(undefined!, engineering, undefined!, undefined!)
  jest.spyOn(sources, 'refresh').mockResolvedValue([])
  const confirm = jest.spyOn(products, 'confirmFeatures').mockResolvedValue(confirmed)
  const match = jest.spyOn(engineering, 'match').mockResolvedValue({ ...confirmed, revision: 5, caseRevision: 9,
    status: 'candidates_ready', artifactId: 'search-1' })
  const automatic = jest.spyOn(recovery, 'matchConfirmed').mockResolvedValue(confirmed)
  const runtime = new DocumentRuntimeService(products, engineering, sources, undefined!, undefined!, undefined!, undefined!, undefined!, recovery)
  return { runtime, confirm, match, automatic }
}

it('returns only the human confirmation receipt until a separate PBOM match is requested', async () => {
  const { runtime, match, automatic } = commands()
  await expect(runtime.execute(actor, 'confirm_features', input)).resolves.toEqual(confirmed)
  await expect(runtime.execute(actor, 'confirm_features', input)).resolves.toEqual(confirmed)
  expect(automatic).not.toHaveBeenCalled()
  expect(match).not.toHaveBeenCalled()
  const request = { ...input, operationId: 'manual-match', expectedRevision: confirmed.revision }
  await expect(runtime.execute(actor, 'match_pbom', request)).resolves.toMatchObject({ artifactId: 'search-1', revision: 5 })
  expect(match).toHaveBeenCalledTimes(1)
  expect(match).toHaveBeenCalledWith(actor, request)
})

it('does not match on failed confirmation or let an assistant confirm', async () => {
  const { runtime, confirm, automatic, match } = commands()
  confirm.mockRejectedValueOnce(new Error('incomplete features'))
  await expect(runtime.execute(actor, 'confirm_features', input)).rejects.toThrow('incomplete features')
  await expect(runtime.execute({ ...actor, surface: 'agent' }, 'confirm_features', input)).rejects.toMatchObject({ code: 'human_decision_required' })
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(automatic).not.toHaveBeenCalled()
  expect(match).not.toHaveBeenCalled()
})

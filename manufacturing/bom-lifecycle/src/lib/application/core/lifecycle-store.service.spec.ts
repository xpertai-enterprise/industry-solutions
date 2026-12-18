jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { LifecycleCaseAggregate } from '../../domain/lifecycle-case.aggregate'
import { LifecycleCaseEntity } from '../../infrastructure/entities'
import { LifecycleStore } from './lifecycle-store.service'

describe('LifecycleStore aggregate persistence', () => {
  it('persists released baseline and PBOM references as SQL-null values', async () => {
    const entity = {
      id: 'case-1', stage: 'baseline_locked', revision: 3,
      baselineId: 'baseline-1', pbomMatchRunId: 'match-1',
      pbomSelectionId: 'selection-1', selectedPbomRootId: 'root-1',
      blockers: [], versionBundle: { requirementBaselineRevision: 1 }
    }
    const aggregate = LifecycleCaseAggregate.restore(entity)
    aggregate.restartNoticePreparation()
    const save = jest.fn(async (value) => value)
    const manager = {
      getRepository: jest.fn((target) => {
        expect(target).toBe(LifecycleCaseEntity)
        return { save }
      })
    }
    const store = Object.create(LifecycleStore.prototype) as LifecycleStore

    await store.saveAggregate(manager as never, entity as never, aggregate)

    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      baselineId: null,
      pbomMatchRunId: null,
      pbomSelectionId: null,
      selectedPbomRootId: null,
      revision: 4
    }))
  })
})

import type { Repository } from 'typeorm'
import {
  QuickQuotationConfigurationFact,
  QuickQuotationProject
} from './quick-quotation.entities'
import { QuickQuotationFactService } from './quick-quotation-fact.service'

describe('QuickQuotationFactService review and invalidation', () => {
  it('accepts one candidate, rejects competing authorities and clears every downstream pointer with SQL null', async () => {
    const project = Object.assign(new QuickQuotationProject(), {
      id: 'project-1',
      status: 'technical_review' as const,
      revision: 7,
      currentPbomMatchRunId: 'run-1',
      currentPbomMatchId: 'match-1',
      selectedPbomRootId: 'root-1',
      selectedPbomCandidateKey: 'candidate-1',
      currentTechnicalRevisionId: 'technical-1',
      currentCostingRevisionId: 'cost-1',
      currentQuotationRevisionId: 'quote-1'
    })
    const selected = fact('fact-selected', 'candidate', 'source-a')
    const competing = fact('fact-competing', 'confirmed', 'source-b')
    const projectUpdate = jest.fn().mockResolvedValue({ affected: 1 })
    const saveFacts = jest.fn(async (value: QuickQuotationConfigurationFact | QuickQuotationConfigurationFact[]) => value)
    const projectTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(project),
      update: projectUpdate
    }
    const factTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(selected),
      find: jest.fn().mockResolvedValue([selected, competing]),
      save: saveFacts,
      update: jest.fn()
    }
    const manager = {
      getRepository: jest.fn((entity: typeof QuickQuotationProject | typeof QuickQuotationConfigurationFact) =>
        entity === QuickQuotationProject ? projectTransactionRepository : factTransactionRepository)
    }
    const rootFactRepository = {
      manager: { transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) },
      find: jest.fn().mockResolvedValue([selected, competing])
    }
    const service = new QuickQuotationFactService(
      {} as Repository<QuickQuotationProject>,
      rootFactRepository as unknown as Repository<QuickQuotationConfigurationFact>
    )

    await service.reviewFact({}, 'project-1', 'fact-selected', {
      decision: 'accept',
      expectedRevision: 1
    })

    expect(selected.status).toBe('confirmed')
    expect(competing.status).toBe('rejected')
    expect(saveFacts).toHaveBeenCalled()
    expect(projectUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'project-1', revision: 7 }),
      expect.objectContaining({
        status: 'configuring',
        currentPbomMatchRunId: null,
        currentPbomMatchId: null,
        selectedPbomRootId: null,
        selectedPbomCandidateKey: null,
        currentTechnicalRevisionId: null,
        currentCostingRevisionId: null,
        currentQuotationRevisionId: null,
        revision: 8
      })
    )
  })

  it('rejects stale review requests before mutating facts', async () => {
    const project = Object.assign(new QuickQuotationProject(), {
      id: 'project-1', status: 'configuring' as const, revision: 2
    })
    const selected = fact('fact-selected', 'candidate', 'source-a')
    const projectTransactionRepository = { findOne: jest.fn().mockResolvedValue(project), update: jest.fn() }
    const factTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(selected),
      find: jest.fn(), save: jest.fn(), update: jest.fn()
    }
    const manager = {
      getRepository: jest.fn((entity: typeof QuickQuotationProject | typeof QuickQuotationConfigurationFact) =>
        entity === QuickQuotationProject ? projectTransactionRepository : factTransactionRepository)
    }
    const service = new QuickQuotationFactService(
      {} as Repository<QuickQuotationProject>,
      {
        manager: { transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) }
      } as unknown as Repository<QuickQuotationConfigurationFact>
    )

    await expect(service.reviewFact({}, 'project-1', 'fact-selected', {
      decision: 'accept', expectedRevision: 99
    })).rejects.toThrow('revision conflict')
    expect(factTransactionRepository.save).not.toHaveBeenCalled()
    expect(projectTransactionRepository.update).not.toHaveBeenCalled()
  })

  it('accepts a batch of independent candidates in one transaction and rejects competing facts', async () => {
    const project = Object.assign(new QuickQuotationProject(), {
      id: 'project-1', status: 'pbom_review' as const, revision: 4
    })
    const first = fact('fact-a', 'candidate', 'source-a', 'arbitrary_feature_a')
    const second = fact('fact-b', 'candidate', 'source-b', 'arbitrary_feature_b')
    const competing = fact('fact-c', 'confirmed', 'source-c', 'arbitrary_feature_a')
    const projectTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(project),
      update: jest.fn().mockResolvedValue({ affected: 1 })
    }
    const factTransactionRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([first, second])
        .mockResolvedValueOnce([first, second, competing]),
      save: jest.fn(async (value: QuickQuotationConfigurationFact[]) => value)
    }
    const manager = {
      getRepository: jest.fn((entity: typeof QuickQuotationProject | typeof QuickQuotationConfigurationFact) =>
        entity === QuickQuotationProject ? projectTransactionRepository : factTransactionRepository)
    }
    const service = new QuickQuotationFactService(
      {} as Repository<QuickQuotationProject>,
      {
        manager: { transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) },
        find: jest.fn().mockResolvedValue([first, second, competing])
      } as unknown as Repository<QuickQuotationConfigurationFact>
    )

    await service.acceptFacts({}, 'project-1', ['fact-a', 'fact-b'])

    expect(first.status).toBe('confirmed')
    expect(second.status).toBe('confirmed')
    expect(competing.status).toBe('rejected')
    expect(projectTransactionRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'project-1', revision: 4 }),
      expect.objectContaining({ status: 'configuring', revision: 5 })
    )
  })

  it('updates manual configuration without rejecting unreviewed source candidates and marks differing values as conflicts', async () => {
    const project = Object.assign(new QuickQuotationProject(), {
      id: 'project-1', status: 'configuring' as const, revision: 2
    })
    const manual = Object.assign(fact('manual-1', 'confirmed', '', 'arbitrary_feature'), {
      sourceType: 'manual' as const,
      value: 'OLD',
      reviewedAt: new Date('2026-07-19T00:00:00Z')
    })
    const candidate = Object.assign(fact('candidate-1', 'candidate', 'source-a', 'arbitrary_feature'), {
      value: 'SOURCE'
    })
    const projectTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(project),
      update: jest.fn().mockResolvedValue({ affected: 1 })
    }
    const save = jest.fn(async (value: QuickQuotationConfigurationFact[]) => value)
    const update = jest.fn().mockResolvedValue({ affected: 2 })
    const factTransactionRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([manual])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([manual, candidate]),
      create: jest.fn((value) => Object.assign(new QuickQuotationConfigurationFact(), value)),
      save,
      update
    }
    const manager = {
      getRepository: jest.fn((entity: typeof QuickQuotationProject | typeof QuickQuotationConfigurationFact) =>
        entity === QuickQuotationProject ? projectTransactionRepository : factTransactionRepository)
    }
    const service = new QuickQuotationFactService(
      {} as Repository<QuickQuotationProject>,
      {
        manager: { transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) },
        find: jest.fn().mockResolvedValue([manual, candidate])
      } as unknown as Repository<QuickQuotationConfigurationFact>
    )

    await service.replaceManualConfiguration({}, 'project-1', [{
      id: 'feature-1', versionId: 'version-1', key: 'arbitrary_feature', name: 'Arbitrary feature',
      valueType: 'string', required: false, position: 1, options: [],
      matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }
    }], { arbitrary_feature: 'MANUAL' }, 2)

    expect(save).toHaveBeenCalledWith([manual])
    expect(candidate.status).toBe('candidate')
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'project-1', key: 'arbitrary_feature' }),
      { status: 'conflict' }
    )
    expect(update).not.toHaveBeenCalledWith(expect.anything(), { status: 'rejected' })
  })

  it('turns inherited project values into rejected audit history when the copied configuration is edited', async () => {
    const project = Object.assign(new QuickQuotationProject(), {
      id: 'project-1', status: 'configuring' as const, revision: 1
    })
    const inherited = Object.assign(fact('copied-1', 'confirmed', 'quick-quotation-project:QQ-SOURCE'), {
      sourceType: 'project_copy' as const,
      value: 'S51'
    })
    const manual = Object.assign(new QuickQuotationConfigurationFact(), {
      id: 'manual-1',
      projectId: 'project-1',
      key: 'arbitrary_feature',
      sourceType: 'manual' as const,
      sourceReference: '',
      revision: 0
    })
    const projectTransactionRepository = {
      findOne: jest.fn().mockResolvedValue(project),
      update: jest.fn().mockResolvedValue({ affected: 1 })
    }
    const save = jest.fn(async (value: QuickQuotationConfigurationFact[]) => value)
    const factTransactionRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([inherited])
        .mockResolvedValueOnce([manual]),
      create: jest.fn(() => manual),
      save,
      update: jest.fn()
    }
    const manager = {
      getRepository: jest.fn((entity: typeof QuickQuotationProject | typeof QuickQuotationConfigurationFact) =>
        entity === QuickQuotationProject ? projectTransactionRepository : factTransactionRepository)
    }
    const service = new QuickQuotationFactService(
      {} as Repository<QuickQuotationProject>,
      {
        manager: { transaction: async (work: (value: typeof manager) => Promise<void>) => work(manager) },
        find: jest.fn().mockResolvedValue([manual, inherited])
      } as unknown as Repository<QuickQuotationConfigurationFact>
    )

    await service.replaceManualConfiguration({}, 'project-1', [{
      id: 'feature-1', versionId: 'version-1', key: 'arbitrary_feature', name: 'Arbitrary feature',
      valueType: 'string', required: false, position: 1, options: [],
      matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }
    }], { arbitrary_feature: 'S56' }, 1)

    expect(manual).toEqual(expect.objectContaining({
      value: 'S56',
      status: 'confirmed',
      revision: 1
    }))
    expect(inherited).toEqual(expect.objectContaining({
      status: 'rejected',
      revision: 2
    }))
    expect(save).toHaveBeenCalledWith([manual, inherited])
    expect(factTransactionRepository.update).not.toHaveBeenCalledWith(
      expect.anything(),
      { status: 'conflict' }
    )
  })
})

function fact(id: string, status: QuickQuotationConfigurationFact['status'], sourceReference: string, key = 'arbitrary_feature') {
  return Object.assign(new QuickQuotationConfigurationFact(), {
    id,
    projectId: 'project-1',
    key,
    value: sourceReference,
    sourceType: 'technical_agreement' as const,
    sourceReference,
    status,
    revision: 1
  })
}

import type { BomReferenceMatch } from '../types'
import {
  QuickQuoteFeatureSourceBinding,
  QuickQuoteTechnicalBomChange,
  QuickQuoteTechnicalBomLine,
  QuickQuoteTechnicalBomRevision,
  QuickQuotationConfigurationFact,
  QuickQuotationProject
} from './quick-quotation.entities'
import { toTechnicalRevisionDto } from './quick-quotation-project.helpers'
import {
  collectTechnicalBomDeletionLines,
  normalizeTechnicalBomLineOrder,
  QuickQuotationProjectService,
  resolveDrawingFeatureBinding,
  resolveQuickQuotePbomSelection
} from './quick-quotation-project.service'

describe('QuickQuotationProjectService PBOM selection', () => {
  const recommendedRootId = 'a773d5e1-ec87-43fd-b16f-eeb4e0de55ba'
  const alternativeRootId = '3f2ec4e0-fc6b-4811-bc1a-d28ef2b45a12'

  function match(): BomReferenceMatch {
    return {
      recommendedCandidateKey: 'local:recommended',
      recommendedRootId,
      topCandidates: [
        { candidateKey: 'local:recommended', rootId: recommendedRootId, rank: 1 },
        { candidateKey: 'local:alternative', rootId: alternativeRootId, rank: 2 }
      ]
    } as BomReferenceMatch
  }

  it('treats the recommended local PBOM as the initial usable selection', () => {
    expect(resolveQuickQuotePbomSelection({}, match())).toEqual({
      candidateKey: 'local:recommended',
      rootId: recommendedRootId
    })
  })

  it('keeps an explicit project selection ahead of the recommendation', () => {
    expect(resolveQuickQuotePbomSelection({
      selectedPbomCandidateKey: 'local:alternative',
      selectedPbomRootId: alternativeRootId
    }, match())).toEqual({
      candidateKey: 'local:alternative',
      rootId: alternativeRootId
    })
  })

  it('soft-deletes a selected Technical BOM subtree without touching sibling lines', () => {
    const lines = [
      { lineKey: 'root', status: 'active' as const },
      { lineKey: 'assembly-a', parentLineKey: 'root', status: 'active' as const },
      { lineKey: 'material-a1', parentLineKey: 'assembly-a', status: 'active' as const },
      { lineKey: 'material-a2', parentLineKey: 'assembly-a', status: 'deleted' as const },
      { lineKey: 'assembly-b', parentLineKey: 'root', status: 'active' as const }
    ]

    expect(collectTechnicalBomDeletionLines(lines, 'assembly-a').map((line) => line.lineKey)).toEqual([
      'assembly-a',
      'material-a1'
    ])
  })

  it('accepts a complete Technical BOM line order and rejects incomplete or duplicate orders', () => {
    const lines = [{ id: 'line-1' }, { id: 'line-2' }, { id: 'line-3' }]

    expect(normalizeTechnicalBomLineOrder(lines, ['line-3', 'line-1', 'line-2'])).toEqual([
      'line-3',
      'line-1',
      'line-2'
    ])
    expect(() => normalizeTechnicalBomLineOrder(lines, ['line-1', 'line-2'])).toThrow('every active line exactly once')
    expect(() => normalizeTechnicalBomLineOrder(lines, ['line-1', 'line-1', 'line-3'])).toThrow('every active line exactly once')
  })

  it('maps arbitrary drawing attributes through versioned bindings without business-name branches', () => {
    const wildcard = Object.assign(new QuickQuoteFeatureSourceBinding(), {
      featureKey: 'custom_feature',
      sourceKind: 'drawing_characteristic' as const,
      sourceCategoryCode: '',
      sourceAttributeCode: 'arbitrary.attribute',
      priority: 10,
      confirmationPolicy: 'manual' as const,
      active: true
    })
    const categorySpecific = Object.assign(new QuickQuoteFeatureSourceBinding(), {
      featureKey: 'category_custom_feature',
      sourceKind: 'drawing_characteristic' as const,
      sourceCategoryCode: 'motor_custom',
      sourceAttributeCode: 'arbitrary.attribute',
      priority: 50,
      confirmationPolicy: 'manual' as const,
      active: true
    })

    expect(resolveDrawingFeatureBinding([wildcard, categorySpecific], {
      categoryCode: 'MOTOR_CUSTOM',
      attributeCode: 'ARBITRARY.ATTRIBUTE'
    })).toBe(categorySpecific)
    expect(resolveDrawingFeatureBinding([wildcard], {
      categoryCode: 'another-category',
      attributeCode: 'arbitrary.attribute'
    })).toBe(wildcard)
  })

  it('returns fact snapshots and a compatible empty component snapshot for old revisions', () => {
    const revision = Object.assign(new QuickQuoteTechnicalBomRevision(), {
      id: 'revision-1',
      projectId: 'project-1',
      revisionNo: 1,
      status: 'locked' as const,
      sourceSuperBomVersionId: 'version-1',
      sourcePbomRootId: 'root-1',
      sourcePbomMatchRunId: 'run-1',
      sourcePbomMatchId: 'match-1',
      sourcePbomCandidateKey: 'candidate-1',
      structureSnapshot: { superBomVersionId: 'version-1', nodes: [], derivedFacts: [] },
      factSnapshot: [{ key: 'rated_voltage', value: 220, sourceType: 'image' as const }],
      validationIssues: [],
      lineCount: 0
    })

    expect(toTechnicalRevisionDto(revision)).toEqual(expect.objectContaining({
      factSnapshot: [{ key: 'rated_voltage', value: 220, sourceType: 'image' }],
      componentContextSnapshot: {
        schemaVersion: 1,
        sources: [],
        components: [],
        supplementalAttributes: [],
        excludedCounts: { unvalidated: 0, rejected: 0 }
      }
    }))
  })

  it('copies only confirmed configuration inputs into a new independent project', async () => {
    const sourceProject = Object.assign(new QuickQuotationProject(), {
      id: 'source-project',
      projectNo: 'QQ-20260723-SOURCE',
      name: 'Source quotation',
      customerName: 'Source customer',
      familyId: 'family-1',
      superBomVersionId: 'version-1',
      status: 'closed' as const,
      quantity: 3,
      revision: 8
    })
    const copiedFacts: QuickQuotationConfigurationFact[] = [
      Object.assign(new QuickQuotationConfigurationFact(), {
        key: 'platform',
        value: 'S51',
        sourceType: 'manual' as const,
        status: 'confirmed' as const
      }),
      Object.assign(new QuickQuotationConfigurationFact(), {
        key: 'platform',
        value: 'S51',
        sourceType: 'drawing' as const,
        status: 'confirmed' as const
      }),
      Object.assign(new QuickQuotationConfigurationFact(), {
        key: 'obsolete',
        value: 'ignored',
        sourceType: 'manual' as const,
        status: 'confirmed' as const
      })
    ]
    const savedProjects: QuickQuotationProject[] = []
    const savedFacts: QuickQuotationConfigurationFact[] = []
    const projectRepository = {
      findOne: jest.fn(async () => sourceProject),
      create: jest.fn((value) => Object.assign(new QuickQuotationProject(), value)),
      save: jest.fn(async (value) => {
        savedProjects.push(value)
        return value
      }),
      manager: {
        transaction: jest.fn(async (work: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<void>) => work({
          getRepository: (entity) => entity === QuickQuotationProject ? projectRepository : factRepository
        }))
      }
    }
    const factRepository = {
      find: jest.fn(async () => copiedFacts),
      create: jest.fn((value) => Object.assign(new QuickQuotationConfigurationFact(), value)),
      save: jest.fn(async (values: QuickQuotationConfigurationFact[]) => {
        savedFacts.push(...values)
        return values
      })
    }
    const familyRepository = { findOne: jest.fn(async () => ({ id: 'family-1', status: 'active' })) }
    const service = createProjectService({
      projectRepository,
      factRepository,
      familyRepository,
      superBomService: { requirePublishedVersion: jest.fn(async () => ({ id: 'version-1', familyId: 'family-1' })) },
      contractService: { loadFeatures: jest.fn(async () => [{ key: 'platform' }]) }
    })
    jest.spyOn(service, 'getProject').mockImplementation(async (_scope, id) => ({
      id,
      projectNo: 'QQ-COPY',
      name: 'Copied quotation',
      familyId: 'family-1',
      superBomVersionId: 'version-1',
      status: 'configuring',
      quantity: 5,
      revision: 1,
      features: [],
      featureBindings: [],
      facts: [],
      sources: []
    }))

    const result = await service.copyProject(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'source-project',
      { name: 'Copied quotation', customerName: 'New customer', quantity: 5 }
    )

    expect(result).toEqual(expect.objectContaining({ name: 'Copied quotation', status: 'configuring' }))
    expect(savedProjects).toHaveLength(1)
    expect(savedProjects[0]).toEqual(expect.objectContaining({
      copiedFromProjectId: 'source-project',
      customerName: 'New customer',
      familyId: 'family-1',
      superBomVersionId: 'version-1',
      status: 'configuring',
      quantity: 5,
      revision: 1
    }))
    expect(savedProjects[0].currentPbomMatchRunId).toBeUndefined()
    expect(savedProjects[0].currentTechnicalRevisionId).toBeUndefined()
    expect(savedProjects[0].currentCostingRevisionId).toBeUndefined()
    expect(savedProjects[0].currentQuotationRevisionId).toBeUndefined()
    expect(savedFacts).toEqual([
      expect.objectContaining({
        key: 'platform',
        value: 'S51',
        sourceType: 'project_copy',
        status: 'confirmed',
        sourceReference: 'quick-quotation-project:QQ-20260723-SOURCE',
        revision: 1
      })
    ])
  })

  it('continues a closed quotation by cloning its locked Technical BOM and invalidating downstream outputs', async () => {
    const sourceProject = Object.assign(new QuickQuotationProject(), {
      id: 'project-1',
      projectNo: 'QQ-001',
      status: 'closed' as const,
      currentTechnicalRevisionId: 'technical-1',
      currentCostingRevisionId: 'costing-1',
      currentQuotationRevisionId: 'quotation-1',
      revision: 9
    })
    const sourceRevision = Object.assign(new QuickQuoteTechnicalBomRevision(), {
      id: 'technical-1',
      projectId: 'project-1',
      revisionNo: 2,
      status: 'locked' as const,
      sourceSuperBomVersionId: 'version-1',
      sourcePbomRootId: 'root-1',
      sourcePbomMatchRunId: 'run-1',
      sourcePbomMatchId: 'match-1',
      sourcePbomCandidateKey: 'candidate-1',
      structureSnapshot: { superBomVersionId: 'version-1', nodes: [], derivedFacts: [] },
      factSnapshot: [],
      componentContextSnapshot: {
        schemaVersion: 1,
        sources: [],
        components: [],
        supplementalAttributes: [],
        excludedCounts: { unvalidated: 0, rejected: 0 }
      }
    })
    const projectUpdates: Array<Record<string, unknown>> = []
    const projectRepository = {
      findOne: jest.fn(async () => sourceProject),
      update: jest.fn(async (_where, value) => { projectUpdates.push(value); return {} }),
      manager: {
        transaction: jest.fn(async (work: (manager: { getRepository: (entity: unknown) => unknown }) => Promise<unknown>) => work({
          getRepository: (entity) => {
            if (entity === QuickQuotationProject) return projectRepository
            if (entity === QuickQuoteTechnicalBomRevision) return technicalRevisionRepository
            if (entity === QuickQuoteTechnicalBomLine) return technicalLineRepository
            if (entity === QuickQuoteTechnicalBomChange) return technicalChangeRepository
            throw new Error('Unexpected repository')
          }
        }))
      }
    }
    const technicalRevisionRepository = {
      manager: projectRepository.manager,
      findOne: jest.fn(async (options: { where?: { id?: string } }) => options.where?.id ? sourceRevision : sourceRevision),
      create: jest.fn((value) => Object.assign(new QuickQuoteTechnicalBomRevision(), value)),
      save: jest.fn(async (value: QuickQuoteTechnicalBomRevision) => Object.assign(value, { id: 'technical-2' }))
    }
    const technicalLineRepository = {
      find: jest.fn(async () => [{
        id: 'line-1',
        lineKey: 'root',
        projectionEvidence: [],
        nodeType: 'assembly',
        description: 'Motor',
        quantity: 1,
        unit: 'PC',
        position: 0,
        level: 0,
        status: 'active',
        sourceType: 'pbom',
        sourceReferences: [],
        ruleTrace: []
      }]),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const technicalChangeRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const service = createProjectService({
      projectRepository,
      technicalRevisionRepository,
      technicalLineRepository,
      technicalChangeRepository
    })
    jest.spyOn(service, 'getTechnicalRevision').mockResolvedValue({
      id: 'technical-2',
      projectId: 'project-1',
      revisionNo: 3,
      status: 'draft',
      sourceSuperBomVersionId: 'version-1',
      sourcePbomRootId: 'root-1',
      sourcePbomMatchRunId: 'run-1',
      sourcePbomMatchId: 'match-1',
      sourcePbomCandidateKey: 'candidate-1',
      structureSnapshot: { superBomVersionId: 'version-1', nodes: [], derivedFacts: [] },
      factSnapshot: [],
      componentContextSnapshot: {
        schemaVersion: 1,
        sources: [],
        components: [],
        supplementalAttributes: [],
        excludedCounts: { unvalidated: 0, rejected: 0 }
      },
      validationIssues: [],
      lineCount: 1
    })

    const result = await service.createProjectRevision(
      { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
      'project-1'
    )

    expect(result).toEqual(expect.objectContaining({ id: 'technical-2', status: 'draft', revisionNo: 3 }))
    expect(projectUpdates).toEqual([
      expect.objectContaining({
        currentTechnicalRevisionId: 'technical-2',
        currentCostingRevisionId: null,
        currentQuotationRevisionId: null,
        status: 'technical_review',
        revision: 10
      })
    ])
  })
})

function createProjectService(overrides: {
  projectRepository?: object
  factRepository?: object
  technicalRevisionRepository?: object
  technicalLineRepository?: object
  technicalChangeRepository?: object
  familyRepository?: object
  superBomService?: object
  contractService?: object
}): QuickQuotationProjectService {
  return new QuickQuotationProjectService(
    overrides.projectRepository as never ?? {} as never,
    {} as never,
    overrides.factRepository as never ?? {} as never,
    overrides.technicalRevisionRepository as never ?? {} as never,
    overrides.technicalLineRepository as never ?? {} as never,
    overrides.technicalChangeRepository as never ?? {} as never,
    overrides.familyRepository as never ?? {} as never,
    {} as never,
    {} as never,
    {} as never,
    overrides.superBomService as never ?? {} as never,
    overrides.contractService as never ?? {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  )
}

import type { Repository } from 'typeorm'
import { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import { BomDocumentIntakePluginConfig } from './bom-document-intake.config'
import { BomContractProductMatch, BomMaterialItem } from './entities'

describe('BomContractProductMatcherService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    assistantId: 'assistant-1'
  }

  const createConfigResolver = (config: BomDocumentIntakePluginConfig) => ({
    resolve: jest.fn(() => config)
  })

  it('matches contract product rows to the highest scoring BOM root', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000001',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000001',
      structureLevel: 0,
      itemNumber: 'BOMROOTA',
      name: 'WE5-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P F CT4 IC411 WF2 IP55 B35 双向 顶右 格兰 SKF RAL7035 防雨罩',
      version: 'A.4',
      latest: '最新'
    }
    const child: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000002',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: 'SKF-001',
      name: '轴承组件',
      chineseDescription: 'SKF轴承 不锈钢格兰 防雨罩 接线盒',
      quantity: '1'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root, child])
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) =>
        items.map((item, index) => ({
          ...item,
          id: `match-${index + 1}`
        }))
      )
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.matchContractProducts(
      {
        contract: {
          contractNo: 'DEMO-CONTRACT-001',
          documentName: 'contract.pdf'
        },
        products: [
          {
            lineNo: 1,
            model: 'YBX4',
            frameSize: '180M',
            capacityKw: '22',
            poles: '2',
            voltage: '380/660',
            frequency: '50',
            insulationClass: 'F',
            explosionProofGrade: 'CT4',
            coolingMethod: 'IC411',
            environment: 'WF2',
            protectionGrade: 'IP55',
            mountingMode: 'B35',
            rotationDirection: '双向',
            terminalBoxPosition: '顶右',
            protocolFeatures: ['SKF', 'RAL7035', '防雨罩']
          }
        ]
      },
      scope
    )

    expect(materialRepository.find).toHaveBeenCalledTimes(2)
    expect(matchRepository.save).toHaveBeenCalled()
    expect(result.total).toBe(1)
    expect(result.matches[0]).toEqual(
      expect.objectContaining({
        id: 'match-1',
        contractNo: 'DEMO-CONTRACT-001',
        recommendedRootId: root.id,
        decision: expect.stringMatching(/auto_recommended|needs_review/)
      })
    )
    expect(result.matches[0].confidence).toBeGreaterThanOrEqual(0.7)
    expect(result.matches[0].scoreAnalysis?.similarity.expression).toContain('baseScore * structuredWeight')
    expect(result.matches[0].scoreAnalysis?.confidence.expression).toContain('score * evidenceCoverage * scoreWeight')
    expect(result.matches[0].scoreAnalysis?.similarity.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'baseScore',
          label: '结构化字段得分'
        }),
        expect.objectContaining({
          key: 'componentScore',
          label: 'BOM组件命中'
        })
      ])
    )
    expect(result.matches[0].topCandidates[0].scoreAnalysis?.confidence.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'evidenceCoverage',
          label: '证据覆盖率'
        })
      ])
    )
    expect(matchRepository.save).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          scoreAnalysis: expect.objectContaining({
            similarity: expect.objectContaining({
              value: result.matches[0].similarity
            }),
            confidence: expect.objectContaining({
              value: result.matches[0].confidence
            })
          }),
          trace: expect.objectContaining({
            productQuery: expect.stringContaining('型号: YBX4'),
            providers: expect.arrayContaining([
              expect.objectContaining({
                provider: 'internal',
                candidateCount: 1
              })
            ])
          })
        })
      ])
    )
    expect(result.matches[0].differences.protocolFeatures.missing).toEqual([])
  })

  it('parses imported BOM root name into motor profile fields before matching', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000101',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000101',
      structureLevel: 0,
      itemNumber: 'LWE_26G30029_019',
      name: 'YBX5-315M-8',
      chineseDescription: 'YBX5-315M-8_75kW_380.0V_B3_顶右_SKF轴承_附图纸',
      version: 'A.4'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const service = new BomContractProductMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[0],
      { create: jest.fn(), save: jest.fn() } as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[1]
    )

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX5',
            frameSize: '315M',
            capacityKw: '75',
            poles: '8',
            voltage: '380.0V',
            mountingMode: 'B3',
            terminalBoxPosition: '顶右'
          }
        ]
      },
      scope
    )

    const modelDifference = result.matches[0].topCandidates[0].differences.baseSpecifications.find(
      (item) => item.field === 'model'
    )

    expect(modelDifference?.bomValue).toBe('YBX5')
    expect(modelDifference?.matched).toBe(true)
    expect(modelDifference?.bomValue).not.toBe('YBX5-315M-8')
  })

  it('uses BomProductProfile fields before deterministic parsing', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000102',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000102',
      structureLevel: 0,
      itemNumber: 'LWE_26G30029_020',
      name: 'YBX5-315M-8',
      chineseDescription: 'YBX5-315M-8_75kW_380.0V_B3'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const productProfileRepository = {
      find: jest.fn(async () => [
        {
          rootId: root.id,
          fields: {
            model: 'YBX5-AI',
            frameSize: '315M',
            poles: '8',
            powerKw: '75'
          }
        }
      ])
    }
    const service = new BomContractProductMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[0],
      { create: jest.fn(), save: jest.fn() } as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[1],
      undefined,
      undefined,
      undefined,
      productProfileRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[5]
    )

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX5-AI',
            frameSize: '315M',
            capacityKw: '75',
            poles: '8'
          }
        ]
      },
      scope
    )

    const modelDifference = result.matches[0].topCandidates[0].differences.baseSpecifications.find(
      (item) => item.field === 'model'
    )

    expect(modelDifference?.bomValue).toBe('YBX5-AI')
    expect(modelDifference?.matched).toBe(true)
  })

  it('matches arbitrary required features by exact feature key without business-specific code', async () => {
    const matchingRoot: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000201',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000201',
      structureLevel: 0,
      itemNumber: 'PBOM-MATCH',
      name: 'Generic matching PBOM'
    }
    const conflictingRoot: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000202',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000202',
      structureLevel: 0,
      itemNumber: 'PBOM-CONFLICT',
      name: 'Generic conflicting PBOM'
    }
    const materialRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([matchingRoot, conflictingRoot])
        .mockResolvedValueOnce([matchingRoot, conflictingRoot])
    }
    const productProfileRepository = {
      find: jest.fn(async () => [
        {
          rootId: matchingRoot.id,
          componentRows: [{
            roleKey: 'arbitrary_role',
            sourceItemId: matchingRoot.id,
            itemNumber: matchingRoot.itemNumber,
            materialRole: 'Arbitrary role'
          }],
          basicAttributes: [{
            key: 'arbitrary_feature',
            value: 'VALUE-A',
            normalizedValue: 'value-a',
            status: 'confirmed'
          }]
        },
        {
          rootId: conflictingRoot.id,
          basicAttributes: [{
            key: 'arbitrary_feature',
            value: 'VALUE-B',
            normalizedValue: 'value-b',
            status: 'confirmed'
          }]
        }
      ])
    }
    const service = new BomContractProductMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[0],
      { create: jest.fn(), save: jest.fn() } as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[1],
      undefined,
      undefined,
      undefined,
      productProfileRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[5]
    )

    const result = await service.matchContractProducts({
      persist: false,
      products: [{
        matchingMode: 'structured',
        lineNo: 1,
        technicalAttributes: [{
          key: 'arbitrary_feature',
          label: 'Arbitrary feature',
          value: 'VALUE-A',
          normalizedValue: 'value-a',
          matchMode: 'exact',
          requiredForMatch: true,
          missingPolicy: 'block',
          matchWeight: 2
        }, {
          key: 'structure.role.arbitrary_role',
          label: 'Arbitrary role',
          value: 'present',
          normalizedValue: 'present',
          matchMode: 'exact',
          requiredForMatch: true,
          missingPolicy: 'block'
        }]
      }]
    }, scope)

    expect(result.matches[0].recommendedRootId).toBe(matchingRoot.id)
    expect(result.matches[0].topCandidates).toEqual(expect.arrayContaining([
      expect.objectContaining({ rootId: matchingRoot.id, eligible: true }),
      expect.objectContaining({
        rootId: conflictingRoot.id,
        eligible: false,
        disqualificationReasons: expect.arrayContaining([expect.stringContaining('arbitrary_feature')])
      })
    ]))
    expect(result.matches[0].topCandidates.find((candidate) => candidate.rootId === matchingRoot.id)?.differences.componentDifferences)
      .toEqual(expect.arrayContaining([expect.objectContaining({
        featureKey: 'arbitrary_feature',
        targetValue: 'value-a',
        bomValue: 'value-a',
        status: '沿用',
        requiredForMatch: true
      }), expect.objectContaining({
        featureKey: 'structure.role.arbitrary_role',
        targetValue: 'present',
        bomValue: 'present',
        status: '沿用',
        requiredForMatch: true
      })]))
  })

  it('blocks a core whole-machine feature conflict but keeps optional differences eligible', async () => {
    const roots = [
      ['00000000-0000-0000-0000-000000000211', 'PBOM-POSITIVE'],
      ['00000000-0000-0000-0000-000000000212', 'PBOM-VOLTAGE-CONFLICT'],
      ['00000000-0000-0000-0000-000000000213', 'PBOM-SPEED-WARNING']
    ].map(([id, itemNumber]) => ({
      id,
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      parentId: null,
      rootId: id,
      structureLevel: 0,
      itemNumber,
      name: itemNumber
    } as BomMaterialItem))
    const values = {
      lead_wire_count: '5', circuit_mode: 'D', rated_voltage: '220', rated_power: '120',
      pole_count: '4P', protection_grade: 'IP44', rated_speed: '1350', duty_type: 'S1', insulation_class: 'B'
    }
    const productProfileRepository = {
      find: jest.fn(async () => roots.map((root, index) => ({
        rootId: root.id,
        basicAttributes: Object.entries({
          ...values,
          ...(index === 1 ? { rated_voltage: '380' } : {}),
          ...(index === 2 ? { rated_speed: '1400' } : {})
        }).map(([key, value]) => ({ key, value, normalizedValue: value.toLowerCase(), status: 'confirmed' }))
      })))
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce(roots).mockResolvedValueOnce(roots)
    }
    const service = new BomContractProductMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[0],
      { create: jest.fn(), save: jest.fn() } as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[1],
      undefined,
      undefined,
      undefined,
      productProfileRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[5]
    )
    const required = new Set(['lead_wire_count', 'circuit_mode', 'rated_voltage', 'rated_power', 'pole_count', 'protection_grade'])

    const result = await service.matchContractProducts({
      persist: false,
      products: [{
        matchingMode: 'structured',
        lineNo: 1,
        technicalAttributes: Object.entries(values).map(([key, value]) => ({
          key,
          label: key,
          value,
          normalizedValue: value.toLowerCase(),
          matchMode: 'exact' as const,
          requiredForMatch: required.has(key),
          missingPolicy: required.has(key) ? 'block' as const : 'warn' as const,
          matchWeight: 1
        }))
      }]
    }, scope)

    const candidate = (rootId: string) => result.matches[0].topCandidates.find((item) => item.rootId === rootId)
    expect(candidate(roots[0].id!)?.eligible).toBe(true)
    expect(candidate(roots[1].id!)).toEqual(expect.objectContaining({
      eligible: false,
      disqualificationReasons: expect.arrayContaining([expect.stringContaining('rated_voltage')])
    }))
    expect(candidate(roots[2].id!)?.eligible).toBe(true)
    expect(candidate(roots[2].id!)?.differences.componentDifferences).toEqual(expect.arrayContaining([
      expect.objectContaining({ featureKey: 'rated_speed', requiredForMatch: false, missingPolicy: 'warn' })
    ]))
  })

  it('falls back to internal matching when knowledgebase retrieval is requested without knowledgebase ids', async () => {
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([])
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.matchContractProducts(
      {
        retrievalProvider: 'knowledgebase',
        products: [{ lineNo: 1, model: 'YBX4' }]
      },
      scope
    )

    expect(result.retrievalProvider).toBe('internal')
    expect(result.requestedRetrievalProvider).toBe('knowledgebase')
    expect(result.recallProviders).toEqual(['internal'])
    expect(result.warnings[0]).toContain('no knowledgebaseIds')
    expect(result.matches[0].decision).toBe('no_recommendation')
  })

  it('loads only the latest match run when querying view data by contract number', async () => {
    const latestMatch: BomContractProductMatch = {
      id: 'match-latest-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      runId: 'run-latest',
      contractNo: 'DEMO-CONTRACT-001',
      lineNo: '1',
      product: { lineNo: 1, model: 'YBX4' },
      similarity: 0.9,
      confidence: 0.88,
      decision: 'auto_recommended',
      scoreAnalysis: {
        similarity: {
          label: '相似度',
          expression: 'stored',
          value: 0.9,
          terms: []
        },
        confidence: {
          label: '匹配置信度',
          expression: 'stored',
          value: 0.88,
          terms: [
            {
              key: 'missingPenalty',
              label: '缺失项扣分',
              value: 0.075,
              contribution: 0.075,
              operator: 'subtract',
              description: '3 个协议/组件/字段缺失项'
            }
          ]
        }
      },
      differences: {
        baseSpecifications: [],
        protocolFeatures: { requested: ['SKF'], matched: [], missing: ['SKF'] },
        bomComponents: { requested: ['轴承'], matched: [], missing: ['轴承'] },
        missingInformation: ['电压: BOM未识别到对应字段'],
        conflicts: []
      },
      reviewStatus: 'pending',
      createdAt: new Date('2026-05-29T10:00:00.000Z')
    }
    const materialRepository = {
      find: jest.fn()
    }
    const matchRepository = {
      findOne: jest.fn(async () => latestMatch),
      find: jest.fn(async () => [
        {
          ...latestMatch,
          id: 'match-latest-10',
          lineNo: '10',
          product: { lineNo: 10, model: 'YBX4' }
        },
        {
          ...latestMatch,
          id: 'match-latest-2',
          lineNo: '2',
          product: { lineNo: 2, model: 'YBX4' }
        },
        latestMatch
      ])
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.getMatchViewData(scope, { contractNo: 'DEMO-CONTRACT-001' })

    expect(matchRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          contractNo: 'DEMO-CONTRACT-001'
        }),
        order: { createdAt: 'DESC' }
      })
    )
    expect(matchRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          contractNo: 'DEMO-CONTRACT-001',
          runId: 'run-latest'
        })
      })
    )
    expect(result.total).toBe(3)
    expect(result.summary.runId).toBe('run-latest')
    expect(result.items.map((item) => item.lineNo)).toEqual(['1', '2', '10'])
    const missingPenaltyTerm = result.items[0].scoreAnalysis?.confidence.terms.find((term) => term.key === 'missingPenalty')
    expect(missingPenaltyTerm?.description).toBe('协议特征缺失 1 项；BOM组件缺失 1 项；基础字段缺失 1 项')
    expect(missingPenaltyTerm?.detailGroups).toEqual([
      { label: '协议特征缺失', count: 1, items: ['SKF'] },
      { label: 'BOM组件缺失', count: 1, items: ['轴承'] },
      { label: '基础字段缺失', count: 1, items: ['电压: BOM未识别到对应字段'] }
    ])
  })

  it('loads candidate BOM detail with the local tree and profile', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000071',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000071',
      structureLevel: 0,
      itemNumber: 'DETAIL-ROOT',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    }
    const child: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000072',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: 'DETAIL-BRG',
      name: '轴承组件',
      chineseDescription: 'SKF轴承'
    }
    const match: BomContractProductMatch = {
      id: 'match-detail-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      runId: 'run-detail',
      lineNo: '1',
      product: { lineNo: 1, model: 'YBX4' },
      similarity: 0.9,
      confidence: 0.86,
      decision: 'auto_recommended',
      candidates: [
        {
          rank: 1,
          candidateKey: `local:${root.id}`,
          localRootId: root.id,
          detailAvailable: true,
          rootId: root.id,
          itemNumber: root.itemNumber,
          score: 0.9,
          confidence: 0.86,
          decision: 'auto_recommended',
          differences: {
            baseSpecifications: [],
            protocolFeatures: { requested: [], matched: [], missing: [] },
            bomComponents: { requested: [], matched: [], missing: [] },
            missingInformation: [],
            conflicts: [],
            componentDifferences: [
              {
                component: '轴承',
                componentKey: 'bearing',
                featureKey: 'bearingBrand',
                targetValue: 'NSK',
                bomValue: 'SKF',
                bomItemId: child.id,
                bomItemNumber: child.itemNumber,
                bomItemName: child.name,
                bomItemPath: 'L1/DETAIL-BRG',
                status: '替换',
                suggestion: '候选BOM同类组件当前值不满足目标要求，建议替换。',
                evidence: ['SKF轴承']
              }
            ]
          },
          evidence: []
        }
      ]
    }
    const materialRepository = {
      find: jest.fn(async () => [root, child])
    }
    const matchRepository = {
      findOne: jest.fn(async () => match)
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const detail = await service.getCandidateBomDetail(scope, {
      matchId: 'match-detail-1',
      candidateRank: 1
    })

    expect(detail.candidate.itemNumber).toBe('DETAIL-ROOT')
    expect(detail.tree[0]).toEqual(expect.objectContaining({ itemNumber: 'DETAIL-ROOT' }))
    expect(detail.tree[0].children?.[0]).toEqual(
      expect.objectContaining({
        differenceStatuses: ['替换'],
        differenceMarkers: [
          expect.objectContaining({
            componentKey: 'bearing',
            bomItemId: child.id,
            bomItemNumber: child.itemNumber
          })
        ]
      })
    )
    expect(detail.profile?.componentFacts).toEqual(expect.arrayContaining([expect.objectContaining({ component: '轴承' })]))
  })

  it('prepares AI review chat message with contract and candidate references', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000081',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000081',
      structureLevel: 0,
      itemNumber: 'AI-ROOT',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    }
    const child: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000082',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: 'AI-BRG',
      name: '轴承组件',
      chineseDescription: 'SKF轴承'
    }
    const match: BomContractProductMatch = {
      id: 'match-ai-1',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      runId: 'run-ai',
      contractNo: 'DEMO-CONTRACT-001',
      lineNo: '1',
      product: {
        lineNo: 1,
        model: 'YBX4',
        frameSize: '180M',
        technicalAttributes: [{ key: 'bearingBrand', value: 'NSK', evidenceText: '合同要求 NSK 轴承' }]
      },
      recommendedCandidateKey: `local:${root.id}`,
      recommendedItemNumber: root.itemNumber,
      similarity: 0.82,
      confidence: 0.76,
      decision: 'needs_review',
      candidates: [
        {
          rank: 1,
          candidateKey: `local:${root.id}`,
          localRootId: root.id,
          detailAvailable: true,
          rootId: root.id,
          itemNumber: root.itemNumber,
          score: 0.82,
          confidence: 0.76,
          decision: 'needs_review',
          differences: {
            baseSpecifications: [],
            protocolFeatures: { requested: [], matched: [], missing: [] },
            bomComponents: { requested: [], matched: [], missing: [] },
            missingInformation: [],
            conflicts: [],
            componentDifferences: [
              {
                component: '轴承',
                componentKey: 'bearing',
                featureKey: 'bearingBrand',
                targetValue: 'NSK',
                bomValue: 'SKF',
                bomItemId: child.id,
                bomItemNumber: child.itemNumber,
                bomItemName: child.name,
                status: '替换',
                suggestion: '建议替换轴承品牌。'
              }
            ]
          },
          evidence: [{ label: '轴承', text: 'SKF轴承' }]
        }
      ],
      differences: {
        baseSpecifications: [],
        protocolFeatures: { requested: [], matched: [], missing: [] },
        bomComponents: { requested: [], matched: [], missing: [] },
        missingInformation: [],
        conflicts: []
      },
      evidence: []
    }
    const materialRepository = {
      find: jest.fn(async () => [root, child])
    }
    const matchRepository = {
      findOne: jest.fn(async () => match),
      save: jest.fn(async (item: BomContractProductMatch) => item)
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const prepared = await service.prepareMatchAiReviewChatMessage(scope, { matchId: 'match-ai-1' })

    expect(prepared.commandKey).toBe('assistant.chat.send_message')
    expect(prepared.payload.text).toContain('bom_save_contract_match_ai_review')
    expect(prepared.payload.references.map((item) => item.label)).toEqual([
      '合同目标画像',
      '算法匹配结论',
      '候选BOM详情#1'
    ])
    expect(prepared.payload.references[0].text).toContain('"model": "YBX4"')
    expect(prepared.payload.references[2].text).toContain('bomTreeDifferenceRows')
    expect(prepared.payload.references[2].text).toContain('AI-BRG')
    expect(matchRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        agentReview: expect.objectContaining({
          status: 'requested',
          clientMessageId: expect.stringContaining('bom-match-ai-review:match-ai-1:')
        })
      })
    )
  })

  it('saves and validates AI review results without accepting the match', async () => {
    const match: BomContractProductMatch = {
      id: 'match-ai-2',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      runId: 'run-ai',
      lineNo: '1',
      product: { lineNo: 1, model: 'YBX4' },
      recommendedCandidateKey: 'local:root-1',
      selectedCandidateKey: 'local:root-1',
      reviewStatus: 'pending',
      candidates: [
        {
          rank: 1,
          candidateKey: 'local:root-1',
          rootId: 'root-1',
          itemNumber: 'ROOT-1',
          score: 0.82,
          confidence: 0.76,
          decision: 'needs_review',
          differences: {
            baseSpecifications: [],
            protocolFeatures: { requested: [], matched: [], missing: [] },
            bomComponents: { requested: [], matched: [], missing: [] },
            missingInformation: [],
            conflicts: []
          },
          evidence: []
        }
      ],
      agentReview: {
        status: 'dispatched',
        clientMessageId: 'message-1'
      },
      similarity: 0.82,
      confidence: 0.76,
      decision: 'needs_review'
    }
    const matchRepository = {
      findOne: jest.fn(async () => match),
      save: jest.fn(async (item: BomContractProductMatch) => item)
    }
    const service = new BomContractProductMatcherService({ find: jest.fn() } as any, matchRepository as any)

    const saved = await service.saveMatchAgentReview(scope, 'match-ai-2', {
      recommendedCandidateKey: 'local:root-1',
      decision: 'agree_with_algorithm',
      confidence: 0.88,
      summary: '同意算法推荐。',
      candidateAssessments: [{ candidateKey: 'local:root-1', summary: '规格最接近。' }],
      differenceReasons: [{ reason: '组件差异可接受。' }],
      openQuestions: ['确认轴承品牌']
    })

    expect(saved.agentReview).toEqual(
      expect.objectContaining({
        status: 'completed',
        recommendedCandidateKey: 'local:root-1',
        decision: 'agree_with_algorithm',
        summary: '同意算法推荐。'
      })
    )
    expect(matchRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        reviewStatus: 'pending',
        selectedCandidateKey: 'local:root-1',
        agentReview: expect.objectContaining({
          status: 'completed'
        })
      })
    )
    await expect(
      service.saveMatchAgentReview(scope, 'match-ai-2', {
        recommendedCandidateKey: 'local:missing',
        decision: 'override_algorithm'
      })
    ).rejects.toThrow("recommendedCandidateKey 'local:missing' is not in this match candidate list")
  })

  it('marks AI review dispatch state from ChatKit results', async () => {
    const match: BomContractProductMatch = {
      id: 'match-ai-3',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      runId: 'run-ai',
      lineNo: '1',
      product: { lineNo: 1, model: 'YBX4' },
      similarity: 0.7,
      confidence: 0.66,
      decision: 'needs_review',
      agentReview: {
        status: 'requested',
        clientMessageId: 'message-1'
      }
    }
    const matchRepository = {
      findOne: jest.fn(async () => match),
      save: jest.fn(async (item: BomContractProductMatch) => item)
    }
    const service = new BomContractProductMatcherService({ find: jest.fn() } as any, matchRepository as any)

    const dispatched = await service.markMatchAiReviewDispatched(scope, {
      matchId: 'match-ai-3',
      clientMessageId: 'message-1',
      threadId: 'thread-1'
    })
    const failed = await service.markMatchAiReviewFailed(scope, {
      matchId: 'match-ai-3',
      errorMessage: 'Assistant unavailable'
    })

    expect(dispatched.agentReview).toEqual(
      expect.objectContaining({
        status: 'dispatched',
        threadId: 'thread-1'
      })
    )
    expect(failed.agentReview).toEqual(
      expect.objectContaining({
        status: 'failed',
        errorMessage: 'Assistant unavailable'
      })
    )
  })

  it('merges internal and knowledgebase candidates in dual recall', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000011',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000011',
      structureLevel: 0,
      itemNumber: 'BOMDUALA',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P F CT4 IC411 WF2 IP55 B35 顶右 SKF RAL7035',
      version: 'A.1',
      latest: '最新'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    }
    const knowledgebase = {
      list: jest.fn(),
      search: jest.fn(async () => [
        {
          pageContent: 'YBX4 180M 22kW 380/660 2P F CT4 IC411 WF2 IP55 B35 顶右 SKF RAL7035',
          metadata: {
            documentType: 'bom-product-profile',
            rootId: root.id,
            itemNumber: root.itemNumber,
            name: root.name,
            score: 0.96
          }
        }
      ]),
      writeChunk: jest.fn()
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.matchContractProducts(
      {
        retrievalProvider: 'dual',
        knowledgebaseIds: ['kb-1'],
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX4',
            frameSize: '180M',
            capacityKw: '22',
            poles: '2',
            voltage: '380/660',
            protocolFeatures: ['SKF', 'RAL7035']
          }
        ]
      },
      scope,
      { knowledgebase }
    )

    expect(knowledgebase.search).toHaveBeenCalled()
    expect(result.retrievalProvider).toBe('dual')
    expect(result.recallProviders).toEqual(['internal', 'knowledgebase'])
    expect(result.matches[0].topCandidates[0].providers).toEqual(['internal', 'knowledgebase'])
    expect(result.matches[0].recommendedRootId).toBe(root.id)
    expect(result.matches[0].topCandidates[0].scoreAnalysis?.similarity.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'providerMergeBonus',
          value: 0.035
        })
      ])
    )
    expect(result.matches[0].trace).toEqual(
      expect.objectContaining({
        productQuery: expect.stringContaining('型号: YBX4'),
        requestedRetrievalMode: undefined,
        retrievalMode: undefined,
        providers: expect.arrayContaining([
          expect.objectContaining({
            provider: 'internal',
            candidateCount: 1
          }),
          expect.objectContaining({
            provider: 'knowledgebase',
            query: expect.stringContaining('机座号: 180M'),
            documents: expect.arrayContaining([
              expect.objectContaining({
                mappingMethod: 'rootId',
                mappingStatus: 'local_profile',
                mappedCandidateKey: `local:${root.id}`
              })
            ])
          })
        ]),
        merges: expect.arrayContaining([
          expect.objectContaining({
            providers: ['internal', 'knowledgebase'],
            mergeBonus: 0.035
          })
        ])
      })
    )
    expect(knowledgebase.search.mock.calls[0][0]).not.toHaveProperty('retrieval')
    expect(result.warnings).toEqual([])
  })

  it('maps knowledgebase material numbers through material master merge mappings before PBOM profile matching', async () => {
    type MatchPlatform = Parameters<BomContractProductMatcherService['matchContractProducts']>[2]
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000211',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000211',
      structureLevel: 0,
      itemNumber: '100001',
      name: 'M8x20 galvanized bolt',
      chineseDescription: 'M8x20 镀锌螺栓 标准物料',
      version: 'A.1',
      latest: '最新'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const knowledgebase = {
      search: jest.fn(async () => [
        {
          pageContent: 'M8x20 镀锌螺栓 标准物料',
          metadata: {
            documentType: 'bom-product-profile',
            itemNumber: '100532',
            name: root.name,
            score: 0.97
          }
        }
      ])
    }
    const governanceService = {
      resolveStandardMaterial: jest.fn(async () => ({
        resolution: {
          method: 'material_master_merge_mapping',
          materialMasterId: 'merged-master-1',
          materialNo: '100532',
          standardMaterialMasterId: 'standard-master-1',
          standardMaterialNo: '100001',
          mappingId: 'mapping-1'
        }
      }))
    }
    const service = new BomContractProductMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[0],
      { create: jest.fn(), save: jest.fn() } as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[1],
      undefined,
      undefined,
      undefined,
      undefined,
      governanceService as unknown as ConstructorParameters<typeof BomContractProductMatcherService>[6]
    )

    const result = await service.matchContractProducts(
      {
        retrievalProvider: 'knowledgebase',
        knowledgebaseIds: ['kb-1'],
        persist: false,
        products: [
          {
            lineNo: 1,
            productName: 'M8x20 galvanized bolt',
            rawText: 'M8x20 镀锌螺栓'
          }
        ]
      },
      scope,
      { knowledgebase: knowledgebase as NonNullable<MatchPlatform>['knowledgebase'] }
    )

    expect(governanceService.resolveStandardMaterial).toHaveBeenCalledWith(scope, { materialNo: '100532' })
    expect(result.matches[0].recommendedRootId).toBe(root.id)
    expect(result.matches[0].recommendedItemNumber).toBe('100001')
    expect(result.matches[0].topCandidates[0]).toEqual(
      expect.objectContaining({
        itemNumber: '100001',
        standardMaterialMasterId: 'standard-master-1',
        standardMaterialNo: '100001',
        sourceMaterialNo: '100532',
        standardResolutionMethod: 'material_master_merge_mapping'
      })
    )
    expect(result.matches[0].trace.providers[0].documents?.[0]).toEqual(
      expect.objectContaining({
        mappingMethod: 'itemNumberVersion',
        mappingStatus: 'local_profile',
        standardMaterialResolution: expect.objectContaining({
          method: 'material_master_merge_mapping',
          sourceMaterialNo: '100532',
          standardMaterialNo: '100001',
          mappingId: 'mapping-1'
        })
      })
    )
  })

  it('uses hybrid knowledgebase retrieval only when graph is ready', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000012',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000012',
      structureLevel: 0,
      itemNumber: 'BOMHYBRIDA',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const knowledgebase = {
      search: jest.fn(async () => [
        {
          pageContent: 'YBX4 180M 22kW 380/660 2P',
          metadata: {
            rootId: root.id,
            itemNumber: root.itemNumber,
            score: 0.95
          }
        }
      ])
    }
    const service = new BomContractProductMatcherService(materialRepository as any, { create: jest.fn(), save: jest.fn() } as any)

    await service.matchContractProducts(
      {
        retrievalProvider: 'knowledgebase',
        retrievalMode: 'hybrid',
        knowledgebaseIds: ['kb-1'],
        knowledgebaseGraphStatuses: {
          'kb-1': {
            graphRagEnabled: true,
            graphStatus: 'ready'
          }
        },
        persist: false,
        products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }]
      },
      scope,
      { knowledgebase: knowledgebase as any }
    )

    expect(knowledgebase.search).toHaveBeenCalledWith(
      expect.objectContaining({
        retrieval: expect.objectContaining({
          mode: 'hybrid'
        })
      })
    )
  })

  it('keeps knowledgebase-only external candidates from becoming auto recommendations', async () => {
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([])
    }
    const knowledgebase = {
      search: jest.fn(async () => [
        {
          pageContent: '外部BOM YBX4 180M 22kW 380/660 2P SKF',
          metadata: {
            itemNumber: 'EXTERNAL-001',
            version: 'A',
            score: 0.99
          }
        }
      ])
    }
    const service = new BomContractProductMatcherService(materialRepository as any, { create: jest.fn(), save: jest.fn() } as any)

    const result = await service.matchContractProducts(
      {
        retrievalProvider: 'knowledgebase',
        knowledgebaseIds: ['kb-1'],
        persist: false,
        products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M', capacityKw: '22', protocolFeatures: ['SKF'] }]
      },
      scope,
      { knowledgebase: knowledgebase as any }
    )

    expect(result.matches[0].decision).toBe('no_recommendation')
    expect(result.matches[0].topCandidates[0]).toEqual(
      expect.objectContaining({
        itemNumber: 'EXTERNAL-001',
        detailAvailable: false,
        decision: 'no_recommendation'
      })
    )
    expect(result.matches[0].trace?.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'knowledgebase',
          documents: expect.arrayContaining([
            expect.objectContaining({
              mappingMethod: 'externalMetadata',
              mappingStatus: 'external_metadata',
              mappedCandidateKey: 'external:external001'
            })
          ])
        })
      ])
    )
  })

  it('indexes imported BOM roots into a knowledgebase', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000021',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000021',
      structureLevel: 0,
      itemNumber: 'BOMKBA',
      name: 'YBX4-250M-4',
      chineseDescription: 'YBX4 250M 55kW 380/660 4P B35',
      version: 'A.2'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const matchRepository = {
      create: jest.fn(),
      save: jest.fn()
    }
    const knowledgebase = {
      list: jest.fn(),
      search: jest.fn(),
      deleteChunks: jest.fn(async () => ({ deletedCount: 0 })),
      writeChunk: jest.fn(async () => ({ status: 'created', chunkId: 'chunk-1' }))
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.indexImportedBomsToKnowledgebase(
      {
        knowledgebaseId: 'kb-1',
        chunkMode: 'root'
      },
      scope,
      {
        knowledgebase,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-1']
      }
    )

    expect(knowledgebase.writeChunk).toHaveBeenCalledTimes(1)
    expect(result.indexedRootCount).toBe(1)
    expect(result.chunkCount).toBe(1)
    expect(result.createdCount).toBe(1)
    expect(result.deletedChunkCount).toBe(0)
    expect(knowledgebase.deleteChunks).toHaveBeenCalledWith(
      expect.objectContaining({
        writeKeyPrefix: `bom-product-profile:v2:${root.id}:`
      })
    )
    expect(knowledgebase.writeChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          documentType: 'bom-product-profile',
          indexVersion: 2,
          source: 'local-bom-tree',
          chunkType: 'root',
          model: 'YBX4',
          frameSize: '250M',
          poles: '4',
          powerKw: '55'
        }),
        text: expect.stringContaining('型号: YBX4'),
        writeKey: expect.stringContaining('bom-product-profile:v2:')
      })
    )
  })

  it('writes one root chunk for each BOM tree even when component facts exist', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000022',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000022',
      structureLevel: 0,
      itemNumber: 'BOMKBB',
      name: 'YBX4-250M-4',
      chineseDescription: 'YBX4 250M 55kW 380/660 4P B35',
      version: 'A.2'
    }
    const child: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000023',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: 'BRGA',
      name: '轴承组件',
      chineseDescription: 'SKF轴承',
      quantity: '2',
      unit: '只'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root, child])
    }
    const knowledgebase = {
      deleteChunks: jest.fn(async () => ({ deletedCount: 2 })),
      writeChunk: jest.fn(async () => ({ status: 'created', chunkId: 'chunk-1' }))
    }
    const service = new BomContractProductMatcherService(materialRepository as any, { create: jest.fn(), save: jest.fn() } as any)

    const result = await service.indexImportedBomsToKnowledgebase(
      {
        knowledgebaseId: 'kb-1',
        chunkMode: 'root',
        indexVersion: 2
      },
      scope,
      {
        knowledgebase: knowledgebase as any,
        xpertId: 'assistant-1',
        agentKey: 'agent-1',
        knowledgebaseIds: ['kb-1']
      }
    )

    expect(result.chunkCount).toBe(1)
    expect(result.deletedChunkCount).toBe(2)
    expect(knowledgebase.writeChunk).toHaveBeenCalledTimes(1)
    expect(knowledgebase.writeChunk).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('BOM成品根节点'),
        metadata: expect.objectContaining({
          chunkType: 'root',
          itemCount: 2
        })
      })
    )
  })

  it('applies pending contract technical conflicts to PBOM matching confidence', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000031',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000031',
      structureLevel: 0,
      itemNumber: 'BOMCONFLICTA',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P F CT4 IC411 WF2 IP55 B35 SKF RAL7035',
      version: 'A.1',
      latest: '最新'
    }
    const materialRepository = {
      find: jest.fn()
        .mockResolvedValueOnce([root])
        .mockResolvedValueOnce([root])
        .mockResolvedValueOnce([root])
        .mockResolvedValueOnce([root])
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const clean = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX4',
            frameSize: '180M',
            capacityKw: '22',
            poles: '2',
            voltage: '380/660',
            protocolFeatures: ['SKF']
          }
        ]
      },
      scope
    )
    const conflicted = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX4',
            frameSize: '180M',
            capacityKw: '22',
            poles: '2',
            voltage: '380/660',
            protocolFeatures: ['SKF'],
            technicalAttributes: [
              {
                key: 'bearingBrand',
                value: 'SKF',
                sourceRole: 'contract'
              },
              {
                key: 'bearingBrand',
                value: 'NSK',
                sourceRole: 'technical_agreement'
              }
            ],
            technicalDifferences: [
              {
                lineNo: '1',
                attributeKey: 'bearingBrand',
                label: '轴承品牌',
                differenceType: 'value_conflict',
                severity: 'error',
                status: 'pending',
                remarkValue: 'SKF',
                agreementValue: 'NSK'
              }
            ]
          }
        ]
      },
      scope
    )

    expect(conflicted.matches[0].confidence).toBeLessThan(clean.matches[0].confidence)
    expect(conflicted.matches[0].differences.protocolFeatures).toEqual(
      expect.objectContaining({
        requested: [],
        matched: [],
        missing: []
      })
    )
    expect(conflicted.matches[0].differences.contractTechnicalDifferences).toEqual([
      expect.objectContaining({
        attributeKey: 'bearingBrand',
        differenceType: 'value_conflict',
        status: 'pending'
      })
    ])
    expect(conflicted.matches[0].scoreAnalysis?.confidence.terms).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'technicalConflictPenalty',
          value: expect.any(Number)
        })
      ])
    )
  })

  it('records component differences when reviewing PBOM candidates', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000091',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000091',
      structureLevel: 0,
      itemNumber: 'BOM-DIFF-ROOT',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    }
    const bearing: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000092',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: 'BOM-DIFF-BRG',
      name: '轴承组件',
      chineseDescription: 'SKF轴承',
      quantity: '2',
      unit: '套'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root, bearing])
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    }
    const service = new BomContractProductMatcherService(materialRepository as any, matchRepository as any)

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'YBX4',
            frameSize: '180M',
            technicalAttributes: [
              {
                key: 'bearingBrand',
                label: '轴承品牌',
                value: 'NSK',
                evidenceText: '合同要求 NSK 轴承',
                sourceRole: 'technical_agreement'
              }
            ]
          }
        ]
      },
      scope
    )

    const candidate = result.matches[0].topCandidates[0]
    expect(candidate.rootId).toBe(root.id)
    expect(candidate.differences.componentDifferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentKey: 'bearing',
          featureKey: 'bearingBrand',
          targetValue: 'NSK',
          bomValue: 'SKF',
          status: '替换'
        })
      ])
    )
    expect(candidate.differences.bomComponents).toEqual(
      expect.objectContaining({
        requested: expect.arrayContaining(['轴承:bearingBrand:NSK']),
        conflicts: expect.arrayContaining(['轴承:bearingBrand:NSK'])
      })
    )
  })

  it('includes non-basic component requirements when ranking PBOM candidates', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000094',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000094',
      structureLevel: 0,
      itemNumber: 'BOM-HT200-ROOT',
      name: 'WE5-315M-4',
      chineseDescription: 'WE5 315M 4P 380V B35'
    }
    const fan: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000095',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: root.id,
      rootId: root.id,
      structureLevel: 1,
      itemNumber: '843030072101',
      name: '风扇',
      chineseDescription: '风扇_WE5-315-4_HT200_8AP.435.054',
      material: 'HT200',
      quantity: '1',
      unit: '个'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root, fan])
    } satisfies Pick<Repository<BomMaterialItem>, 'find'>
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input }) as BomContractProductMatch),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    } satisfies Pick<Repository<BomContractProductMatch>, 'create' | 'save'>
    const service = new BomContractProductMatcherService(
      materialRepository as Repository<BomMaterialItem>,
      matchRepository as Repository<BomContractProductMatch>
    )

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [
          {
            lineNo: 1,
            model: 'WE5',
            frameSize: '315M',
            poles: '4',
            voltage: '380',
            mountingMode: 'B35',
            protocolFeatures: ['铸铝风扇'],
            technicalAttributes: [
              {
                key: 'fanMaterial',
                label: '风扇材质',
                value: '铸铝',
                evidenceText: '合同要求铸铝风扇',
                sourceRole: 'technical_agreement'
              }
            ]
          }
        ]
      },
      scope
    )

    const candidate = result.matches[0].topCandidates[0]
    expect(result.matches[0].recommendedRootId).toBe(root.id)
    expect(candidate.differences.bomComponents.requested).toEqual(
      expect.arrayContaining(['风扇:fanMaterial:铸铝'])
    )
    expect(candidate.differences.bomComponents.missing).toEqual([])
    expect(candidate.differences.bomComponents.uncertain).toEqual(
      expect.arrayContaining(['风扇:fanMaterial:铸铝'])
    )
    expect(candidate.differences.protocolFeatures.missing).not.toContain('铸铝风扇')
    expect(candidate.differences.protocolFeatures.uncertain).toEqual(expect.arrayContaining(['铸铝风扇']))
    expect(candidate.differences.componentDifferences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          componentKey: 'fan',
          featureKey: 'fanMaterial',
          targetValue: '铸铝',
          bomValue: 'HT200',
          status: '需确认'
        })
      ])
    )
    expect(candidate.scoreBreakdown?.componentScore).toBeGreaterThan(0)
    expect(candidate.scoreBreakdown?.penalty).toBeGreaterThan(0)
    expect(result.matches[0].scoreAnalysis?.confidence.terms.map((term) => term.key)).toEqual(
      expect.arrayContaining(['score', 'evidenceCoverage', 'uncertainPenalty'])
    )
  })

  it('uses plugin matching defaultTopK when the request omits topK', async () => {
    const roots = [
      ['001', 'A'],
      ['002', 'B'],
      ['003', 'C']
    ].map(([suffix, sampleCode]) => ({
      id: `00000000-0000-0000-0000-000000000${suffix}`,
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: `00000000-0000-0000-0000-000000000${suffix}`,
      structureLevel: 0,
      itemNumber: `BOMTOPK${sampleCode}`,
      name: `YBX4-180M-${suffix}`,
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    })) as BomMaterialItem[]
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce(roots).mockResolvedValueOnce(roots)
    }
    const matchRepository = {
      create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
      save: jest.fn(async (items: BomContractProductMatch[]) => items)
    }
    const service = new BomContractProductMatcherService(
      materialRepository as any,
      matchRepository as any,
      undefined,
      createConfigResolver({
        matching: JSON.stringify({
          defaultTopK: 2
        })
      }) as any
    )

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [{ lineNo: 1, model: 'YBX4' }]
      },
      scope
    )

    expect(result.matches[0].topCandidates).toHaveLength(2)
  })

  it('allows plugin field weights to change candidate ranking', async () => {
    const modelMatch: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000041',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000041',
      structureLevel: 0,
      itemNumber: 'MODEL-MATCH',
      name: 'YBX4-200M',
      chineseDescription: 'YBX4 200M'
    }
    const frameMatch: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000042',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000042',
      structureLevel: 0,
      itemNumber: 'FRAME-MATCH',
      name: 'YE3-180M',
      chineseDescription: 'YE3 180M 22kW'
    }
    const createService = (config: BomDocumentIntakePluginConfig = {}) => {
      const roots = [modelMatch, frameMatch]
      const materialRepository = {
        find: jest.fn().mockResolvedValueOnce(roots).mockResolvedValueOnce(roots)
      }
      return new BomContractProductMatcherService(
        materialRepository as any,
        {
          create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
          save: jest.fn(async (items: BomContractProductMatch[]) => items)
        } as any,
        undefined,
        createConfigResolver(config) as any
      )
    }

    const input = {
      persist: false,
      products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M', capacityKw: '22' }]
    }
    const defaultResult = await createService().matchContractProducts(input, scope)
    const weightedResult = await createService({
      matching: JSON.stringify({
        fieldWeights: {
          model: 100,
          frameSize: 1
        }
      })
    }).matchContractProducts(input, scope)

    expect(defaultResult.matches[0].topCandidates[0].itemNumber).toBe('FRAME-MATCH')
    expect(weightedResult.matches[0].topCandidates[0].itemNumber).toBe('MODEL-MATCH')
  })

  it('uses plugin confidence thresholds for match decisions', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000051',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000051',
      structureLevel: 0,
      itemNumber: 'BOMTHRESHOLDA',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M 22kW 380/660 2P'
    }
    const materialRepository = {
      find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
    }
    const service = new BomContractProductMatcherService(
      materialRepository as any,
      {
        create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
        save: jest.fn(async (items: BomContractProductMatch[]) => items)
      } as any,
      undefined,
      createConfigResolver({
        matching: JSON.stringify({
          confidence: {
            autoRecommendThreshold: 1,
            reviewThreshold: 1
          }
        })
      }) as any
    )

    const result = await service.matchContractProducts(
      {
        persist: false,
        products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M', capacityKw: '22', poles: '2', frequency: '50' }]
      },
      scope
    )

    expect(result.matches[0].confidence).toBeLessThan(1)
    expect(result.matches[0].decision).toBe('no_recommendation')
  })

  it('applies provider merge bonus when combining recall candidates', async () => {
    const root: BomMaterialItem = {
      id: '00000000-0000-0000-0000-000000000061',
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1',
      parentId: null,
      rootId: '00000000-0000-0000-0000-000000000061',
      structureLevel: 0,
      itemNumber: 'BOMMERGEA',
      name: 'YBX4-180M-2',
      chineseDescription: 'YBX4 180M'
    }
    const run = async (twoProviderBonus: number) => {
      const materialRepository = {
        find: jest.fn().mockResolvedValueOnce([root]).mockResolvedValueOnce([root])
      }
      const knowledgebase = {
        list: jest.fn(),
        search: jest.fn(async () => [
          {
            pageContent: 'YBX4 180M',
            metadata: {
              documentType: 'bom-product-profile',
              rootId: root.id,
              itemNumber: root.itemNumber,
              score: 0.5
            }
          }
        ]),
        writeChunk: jest.fn()
      }
      const service = new BomContractProductMatcherService(
        materialRepository as any,
        {
          create: jest.fn((input: Partial<BomContractProductMatch>) => ({ ...input })),
          save: jest.fn(async (items: BomContractProductMatch[]) => items)
        } as any,
        undefined,
        createConfigResolver({
          matching: JSON.stringify({
            merge: {
              twoProviderBonus
            }
          })
        }) as any
      )
      return service.matchContractProducts(
        {
          retrievalProvider: 'dual',
          knowledgebaseIds: ['kb-1'],
          persist: false,
          products: [{ lineNo: 1, model: 'YBX4', frameSize: '180M' }]
        },
        scope,
        { knowledgebase }
      )
    }

    const noBonus = await run(0)
    const highBonus = await run(0.1)

    expect(highBonus.matches[0].topCandidates[0].providers).toEqual(['internal', 'knowledgebase'])
    expect(highBonus.matches[0].topCandidates[0].score).toBeGreaterThan(noBonus.matches[0].topCandidates[0].score)
    expect(highBonus.matches[0].trace?.merges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providers: ['internal', 'knowledgebase'],
          mergeBonus: 0.1
        })
      ])
    )
  })
})

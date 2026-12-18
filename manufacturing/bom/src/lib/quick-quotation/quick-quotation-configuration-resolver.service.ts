import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  QuickQuoteSuperBomNode,
  QuickQuoteSuperBomRule,
  QuickQuotationConfigurationFact,
  QuickQuotationProject
} from './quick-quotation.entities'
import { QuickQuotationContractService } from './quick-quotation-contract.service'
import { collapseConfirmedFacts, requireId, scopeWhere } from './quick-quotation-project.helpers'
import { SuperBomRuleEngineService } from './super-bom-rule-engine.service'
import type {
  QuickQuotationFactValue,
  QuickQuotationScope,
  SuperBomFeatureDefinitionDto,
  SuperBomStructureIntentDto
} from './quick-quotation.types'

export interface QuickQuotationConfigurationStructureContext {
  features: SuperBomFeatureDefinitionDto[]
  facts: QuickQuotationConfigurationFact[]
  factMap: Map<string, QuickQuotationFactValue>
  structureIntent: SuperBomStructureIntentDto
}

@Injectable()
export class QuickQuotationConfigurationResolverService {
  constructor(
    @InjectRepository(QuickQuotationConfigurationFact)
    private readonly factRepository: Repository<QuickQuotationConfigurationFact>,
    @InjectRepository(QuickQuoteSuperBomNode)
    private readonly nodeRepository: Repository<QuickQuoteSuperBomNode>,
    @InjectRepository(QuickQuoteSuperBomRule)
    private readonly ruleRepository: Repository<QuickQuoteSuperBomRule>,
    private readonly contractService: QuickQuotationContractService,
    private readonly ruleEngine: SuperBomRuleEngineService
  ) {}

  async resolve(
    scope: QuickQuotationScope,
    project: QuickQuotationProject
  ): Promise<QuickQuotationConfigurationStructureContext> {
    const projectId = requireId(project.id, 'quick quotation project')
    const [features, facts, nodes, rules] = await Promise.all([
      this.contractService.loadFeatures(scope, project.superBomVersionId),
      this.factRepository.find({
        where: { ...scopeWhere(scope), projectId, status: In(['confirmed', 'conflict']) }
      }),
      this.nodeRepository.find({ where: { ...scopeWhere(scope), versionId: project.superBomVersionId } }),
      this.ruleRepository.find({
        where: { ...scopeWhere(scope), versionId: project.superBomVersionId, active: true }
      })
    ])
    const conflict = facts.find((fact) => fact.status === 'conflict')
    if (conflict) throw new Error(`Configuration fact '${conflict.key}' has unresolved conflicting values`)
    const factMap = collapseConfirmedFacts(facts)
    const missingFeature = features.find((feature) =>
      (feature.required || feature.matchPolicy.requiredForMatch || feature.matchPolicy.missingPolicy === 'block') &&
      !factMap.has(feature.key)
    )
    if (missingFeature) throw new Error(`Required feature '${missingFeature.name}' has not been selected`)
    const sliced = this.ruleEngine.slice({ nodes, rules, facts: new Map(factMap) })
    return {
      features,
      facts,
      factMap,
      structureIntent: {
        superBomVersionId: project.superBomVersionId,
        nodes: sliced.lines
          .filter((line) => line.included)
          .map((line) => ({
            nodeKey: line.lineKey,
            parentNodeKey: line.parentLineKey,
            nodeType: line.nodeType,
            description: line.description,
            specification: line.specification,
            quantity: line.quantity,
            unit: line.unit,
            level: line.level,
            sourceReferences: line.sourceReferences,
            ruleTrace: line.ruleTrace
          })),
        derivedFacts: sliced.derivedFacts
      }
    }
  }
}

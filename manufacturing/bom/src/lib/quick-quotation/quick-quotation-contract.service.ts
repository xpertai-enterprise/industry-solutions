import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  QuickQuoteFeatureDefinition,
  QuickQuoteFeatureOption,
  QuickQuoteFeatureSourceBinding
} from './quick-quotation.entities'
import { requireId, scopeWhere } from './quick-quotation-project.helpers'
import type {
  QuickQuotationScope,
  SuperBomFeatureDefinitionDto,
  SuperBomFeatureSourceBindingDto
} from './quick-quotation.types'

@Injectable()
export class QuickQuotationContractService {
  constructor(
    @InjectRepository(QuickQuoteFeatureDefinition)
    private readonly featureRepository: Repository<QuickQuoteFeatureDefinition>,
    @InjectRepository(QuickQuoteFeatureOption)
    private readonly optionRepository: Repository<QuickQuoteFeatureOption>,
    @InjectRepository(QuickQuoteFeatureSourceBinding)
    private readonly bindingRepository: Repository<QuickQuoteFeatureSourceBinding>
  ) {}

  async loadFeatures(scope: QuickQuotationScope, versionId: string): Promise<SuperBomFeatureDefinitionDto[]> {
    const features = await this.featureRepository.find({
      where: { ...scopeWhere(scope), versionId, active: true },
      order: { position: 'ASC', key: 'ASC' }
    })
    const ids = features.flatMap((feature) => feature.id ? [feature.id] : [])
    const options = ids.length
      ? await this.optionRepository.find({
        where: { ...scopeWhere(scope), featureId: In(ids), active: true },
        order: { position: 'ASC' }
      })
      : []
    return features.map((feature) => ({
      id: requireId(feature.id, 'feature'),
      versionId: feature.versionId,
      key: feature.key,
      name: feature.name,
      description: feature.description,
      valueType: feature.valueType,
      required: feature.required,
      matchPolicy: feature.matchPolicy ?? {
        mode: 'exact',
        requiredForMatch: feature.required,
        weight: 1,
        missingPolicy: feature.required ? 'block' : 'warn'
      },
      position: feature.position,
      options: options.filter((option) => option.featureId === feature.id).map((option) => ({
        id: requireId(option.id, 'feature option'),
        featureId: option.featureId,
        code: option.code,
        label: option.label,
        value: option.value,
        position: option.position,
        active: option.active
      }))
    }))
  }

  async loadBindings(
    scope: QuickQuotationScope,
    versionId: string
  ): Promise<SuperBomFeatureSourceBindingDto[]> {
    const bindings = await this.bindingRepository.find({
      where: { ...scopeWhere(scope), versionId, active: true },
      order: { priority: 'ASC', featureKey: 'ASC' }
    })
    return bindings.map((binding) => ({
      id: requireId(binding.id, 'feature source binding'),
      versionId: binding.versionId,
      featureKey: binding.featureKey,
      sourceKind: binding.sourceKind,
      sourceCategoryCode: binding.sourceCategoryCode || undefined,
      sourceAttributeCode: binding.sourceAttributeCode,
      priority: binding.priority,
      confirmationPolicy: binding.confirmationPolicy,
      active: binding.active
    }))
  }
}

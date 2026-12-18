import { Injectable } from '@nestjs/common'
import type { MaterialNormalizedDraft, MaterialScope } from '../contracts'
import { MaterialCatalogService } from '../catalog/material-catalog.service'

export type MaterialOntologyValidation = {
  valid: boolean
  errors: string[]
  warnings: string[]
}

@Injectable()
export class MaterialOntologyValidatorService {
  constructor(private readonly catalogService: MaterialCatalogService) {}

  async validate(scope: MaterialScope, draft: MaterialNormalizedDraft): Promise<MaterialOntologyValidation> {
    const context = await this.catalogService.getPublishedContext(scope)
    const errors: string[] = []
    const warnings: string[] = []
    const category = context.categories.find((item) => item.code === draft.primaryCategoryCode)
    if (!category) errors.push('primary_category_not_found')
    else if (!category.leaf) errors.push('primary_category_must_be_leaf')
    const attributeByCode = new Map(context.attributes.map((item) => [item.code, item]))
    const inputByCode = new Map((draft.attributes ?? []).map((item) => [item.attributeCode, item]))
    for (const attribute of draft.attributes ?? []) {
      const definition = attributeByCode.get(attribute.attributeCode)
      if (!definition) {
        errors.push(`attribute_not_found:${attribute.attributeCode}`)
        continue
      }
      if (definition.dataType !== attribute.value.kind && !(definition.dataType === 'list' && attribute.value.kind === 'list')) {
        errors.push(`attribute_type_mismatch:${attribute.attributeCode}:${definition.dataType}:${attribute.value.kind}`)
      }
      if ('unitCode' in attribute.value && definition.standardUnitCode && attribute.value.unitCode !== definition.standardUnitCode) {
        errors.push(`attribute_unit_not_normalized:${attribute.attributeCode}`)
      }
      if (definition.dataType === 'enum' && attribute.value.kind === 'enum') {
        const allowed = context.codeValues
          .filter((item) => item.codeSetId === definition.codeSetId)
          .map((item) => item.code)
        if (!definition.codeSetId || !allowed.includes(attribute.value.code)) {
          errors.push(`attribute_enum_value_not_found:${attribute.attributeCode}:${attribute.value.code}`)
        }
      }
    }
    if (category) {
      const policyDefinitionIds = new Map(context.attributes.map((item) => [item.id, item.code]))
      for (const policy of context.policies.filter((item) => item.categoryId === category.id)) {
        const code = policyDefinitionIds.get(policy.attributeDefinitionId)
        if (!code) continue
        if (policy.required && !inputByCode.has(code)) errors.push(`required_attribute_missing:${code}`)
        else if (!inputByCode.has(code) && policy.missingPolicy === 'penalize') warnings.push(`recommended_attribute_missing:${code}`)
      }
    }
    if (!draft.baseUnitCode) warnings.push('base_unit_missing')
    if (!draft.materialKind) warnings.push('material_kind_missing')
    return { valid: errors.length === 0, errors, warnings }
  }
}

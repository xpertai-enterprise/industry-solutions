import { createHash } from 'node:crypto'
import type { BomMaterialMaster } from '../../entities'
import type { MaterialAttributeValue, MaterialIdentifier } from '../entities'
import type { CanonicalEmbeddingDocument, MaterialEmbeddingView, MaterialNormalizedDraft } from '../contracts'
import { MATERIAL_ONTOLOGY_SCHEMA_VERSION } from '../contracts'

export type CanonicalMaterialProfile = {
  material: BomMaterialMaster
  identifiers: MaterialIdentifier[]
  attributes: MaterialAttributeValue[]
}

export class CanonicalEmbeddingSerializer {
  serialize(profile: CanonicalMaterialProfile): CanonicalEmbeddingDocument[] {
    return (['identity', 'specification', 'application'] as const).map((view) => {
      const text = this.serializeView(profile, view)
      return { view, text, contentHash: createHash('sha256').update(text).digest('hex') }
    })
  }

  serializeView(profile: CanonicalMaterialProfile, view: MaterialEmbeddingView): string {
    const material = profile.material
    const lines = [
      `schema=bom.material_ontology@${material.ontologyVersion ?? MATERIAL_ONTOLOGY_SCHEMA_VERSION}`,
      `view=${view}`,
      field('category', material.primaryCategoryCode ?? material.category),
      field('name', material.materialName)
    ].filter((value): value is string => Boolean(value))
    if (view === 'identity') {
      const aliases = uniqueSorted(material.aliases ?? [])
      const identifiers = profile.identifiers
        .filter((item) => item.status === 'approved')
        .sort((left, right) => `${left.type}:${left.normalizedValue}`.localeCompare(`${right.type}:${right.normalizedValue}`))
        .map((item) => `${item.type}=${escapeValue(item.normalizedValue)}`)
      if (aliases.length) lines.push(`aliases=[${aliases.map(escapeValue).join(';')}]`)
      if (identifiers.length) lines.push(`identifiers=[${identifiers.join(';')}]`)
      addAttributeSubset(lines, profile.attributes, new Set(['brand', 'model', 'manufacturer_part_number', 'drawing_number']))
    } else if (view === 'specification') {
      const specification = field('specification', material.specification)
      if (specification) lines.push(specification)
      addAttributeSubset(lines, profile.attributes)
    } else {
      const materialKind = field('material_kind', material.materialKind)
      if (materialKind) lines.push(materialKind)
      addAttributeSubset(lines, profile.attributes, new Set(['function_use_context', 'manufacturing_process']))
    }
    return lines.filter((value): value is string => Boolean(value)).join('\n')
  }

  serializeDraft(draft: MaterialNormalizedDraft, ontologyVersion: string): CanonicalEmbeddingDocument[] {
    return (['identity', 'specification', 'application'] as const).map((view) => {
      const lines = [
        `schema=bom.material_ontology@${ontologyVersion}`,
        `view=${view}`,
        field('category', draft.primaryCategoryCode),
        field('name', draft.canonicalName)
      ].filter((value): value is string => Boolean(value))
      if (view === 'identity') {
        if (draft.aliases?.length) lines.push(`aliases=[${uniqueSorted(draft.aliases).map(escapeValue).join(';')}]`)
        const identities = [
          ['material_no', draft.materialNo],
          ['brand', draft.brand],
          ['model', draft.model],
          ['manufacturer_part_number', draft.manufacturerPartNo],
          ['drawing_number', draft.drawingNo]
        ].flatMap(([key, value]) => value ? [`${key}=${escapeValue(value)}`] : [])
        identities.push(...[...(draft.identifiers ?? [])]
          .sort((left, right) => `${left.type}:${left.value}`.localeCompare(`${right.type}:${right.value}`))
          .map((item) => `${item.type}=${escapeValue(item.value)}`))
        if (identities.length) lines.push(`identifiers=[${identities.join(';')}]`)
        addDraftAttributes(lines, draft, new Set(['brand', 'model', 'manufacturer_part_number', 'drawing_number']))
      } else if (view === 'specification') {
        const specification = field('specification', draft.specification)
        if (specification) lines.push(specification)
        addDraftAttributes(lines, draft)
      } else {
        const materialKind = field('material_kind', draft.materialKind)
        if (materialKind) lines.push(materialKind)
        const functionUseContext = field('function_use_context', draft.functionUseContext)
        if (functionUseContext) lines.push(functionUseContext)
        if (draft.manufacturingProcess?.length) lines.push(`manufacturing_process=[${uniqueSorted(draft.manufacturingProcess).map(escapeValue).join(';')}]`)
        addDraftAttributes(lines, draft, new Set(['function_use_context', 'manufacturing_process']))
      }
      const text = lines.filter((value): value is string => Boolean(value)).join('\n')
      return { view, text, contentHash: createHash('sha256').update(text).digest('hex') }
    })
  }
}

function addAttributeSubset(lines: string[], attributes: MaterialAttributeValue[], allowed?: Set<string>) {
  const values = attributes
    .filter((item) => !allowed || allowed.has(item.attributeCode))
    .sort((left, right) => left.attributeCode.localeCompare(right.attributeCode))
    .map((item) => `${item.attributeCode}=${serializeValue(item.normalizedValue)}`)
  if (values.length) lines.push(`attributes=[${values.join(';')}]`)
}

function addDraftAttributes(lines: string[], draft: MaterialNormalizedDraft, allowed?: Set<string>) {
  const values = (draft.attributes ?? [])
    .filter((item) => !allowed || allowed.has(item.attributeCode))
    .sort((left, right) => left.attributeCode.localeCompare(right.attributeCode))
    .map((item) => `${item.attributeCode}=${serializeValue(item.value)}`)
  if (values.length) lines.push(`attributes=[${values.join(';')}]`)
}

function serializeValue(value: MaterialAttributeValue['normalizedValue']): string {
  switch (value.kind) {
    case 'text': return escapeValue(value.value)
    case 'number': return `${stableNumber(value.value)}${value.unitCode ? ` ${value.unitCode}` : ''}`
    case 'boolean': return value.value ? 'true' : 'false'
    case 'enum': return escapeValue(value.code)
    case 'range': return `${value.min === undefined ? '' : stableNumber(value.min)}..${value.max === undefined ? '' : stableNumber(value.max)}${value.unitCode ? ` ${value.unitCode}` : ''}`
    case 'tolerance': return `${stableNumber(value.nominal)} +${stableNumber(value.plus)}/-${stableNumber(value.minus)} ${value.unitCode}`
    case 'list': return `[${value.items.map(serializeValue).join(',')}]`
  }
}

function field(name: string, value: string | undefined) {
  return value?.trim() ? `${name}=${escapeValue(value)}` : undefined
}

function escapeValue(value: string) {
  return value.trim().replace(/[\n\r;\[\]]+/g, ' ')
}

function stableNumber(value: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(12)))
}

function uniqueSorted(values: string[]) {
  return [...new Set(values.map((item) => item.trim()).filter(Boolean))].sort((left, right) => left.localeCompare(right))
}

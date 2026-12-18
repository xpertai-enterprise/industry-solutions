import { atomicDescriptionDefinitions, parseDescription, validateDescriptionCoverage, type DescriptionCoverage } from './super-bom-description'
import { emptySuperBomModel, superBomModelSchema, type SuperBomModel } from './super-bom-model'
import { importDigest, type ParsedSuperBomImport } from './super-bom-import-package'
import type { JsonObject } from './types'
import { requirementCategoryLabel } from './super-bom-labels'

export const jsonObject = (value: unknown): JsonObject => JSON.parse(JSON.stringify(value)) as JsonObject

export function modelFromImport(input: ParsedSuperBomImport, datasetId: string): SuperBomModel {
  const sourceRef = { datasetId, sourceHash: input.manifest.sourceSha256, packageHash: input.packageHash }
  if (input.model !== undefined) {
    const model = superBomModelSchema.parse(input.model)
    if (model.importDatasetRefs.length !== 1 || model.importDatasetRefs[0].sourceHash !== sourceRef.sourceHash) throw new Error('import_model_dataset_mismatch')
    const previousId = model.importDatasetRefs[0].datasetId
    model.importDatasetRefs = [sourceRef]
    model.sourceEvidence = model.sourceEvidence.map(evidence => ({ ...evidence,
      ...(evidence.sourceFileRef === `dataset:${previousId}` ? { sourceFileRef: `dataset:${datasetId}` } : {}) }))
    return withDescriptionDefinitions(superBomModelSchema.parse(model))
  }
  const model = emptySuperBomModel()
  model.importDatasetRefs = [sourceRef]
  const evidenceId = `source-${sourceRef.sourceHash.slice(0, 20)}`
  model.sourceEvidence.push({ id: evidenceId, sourceType: 'source_file', sourceFileHash: sourceRef.sourceHash,
    sourceFileRef: `dataset:${datasetId}`, sourceLocator: 'field-definitions.json; source-records.jsonl',
    documentName: input.envelope.sourceFileName, sourceBlockIds: [], evidenceText: '来源报表字段与逐行实际取值；样本取值不构成合法组合或枚举约束。' })
  model.requirementCategories = [...new Set(input.features.map(feature => feature.categoryKey))].map((code, position) => ({ code, name: requirementCategoryLabel(code), position, evidenceIds: [evidenceId] }))
  model.featureDefinitions = input.features.map((feature, position) => ({ key: feature.key, revision: 1, name: feature.name,
    valueType: feature.valueType, ...(feature.unit ? { unit: feature.unit } : {}), categoryKey: feature.categoryKey,
    requirementCategoryCode: feature.categoryKey, purposes: ['display'], aliases: [], position, options: [], optionValidation: 'warn', evidenceIds: [evidenceId] }))
  // These are provenance classes, not inferred engineering classifications or interchangeable roles.
  model.objectClasses = [{ key: 'source_object', revision: 1, name: '来源对象', featureDefinitionRefs: input.features.filter(f => f.ownerKind !== 'root').map(f => f.key), evidenceIds: [evidenceId] }]
  model.featureAssignments = input.features.map(feature => ({ key: feature.key, definitionRef: feature.key, definitionRevision: 1,
    ownerKind: feature.ownerKind === 'root' ? 'root' : 'object_class', ownerRef: feature.ownerKind === 'root' ? 'root' : 'source_object',
    required: false, matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }, evidenceIds: [evidenceId] }))
  return withDescriptionDefinitions(superBomModelSchema.parse(model))
}

export type SourceFactInput = { kind: 'record' | 'configuration' | 'node' | 'material' | 'value' | 'description' | 'field'; key: string; configurationId?: string; parentKey?: string; payload: JsonObject }
export function* sourceFacts(input: ParsedSuperBomImport): Generator<SourceFactInput> {
  for (const field of input.fields) yield { kind: 'field', key: field.key, payload: jsonObject(field) }
  const definitionMap = new Map(input.features.map(f => [f.key, f]))
  for (const record of input.records) yield { kind: 'record', key: record.recordId, configurationId: record.configurationId, payload: jsonObject(record) }
  for (const configuration of input.configurations) {
    yield { kind: 'configuration', key: configuration.id, configurationId: configuration.id, payload: jsonObject(configuration) }
    for (const [key, value] of Object.entries(configuration.rootFeatureValues)) yield { kind: 'value', key: `${configuration.id}:${key}`, configurationId: configuration.id,
      payload: jsonObject({ definitionRef: key, assignmentRef: key, ownerKind: 'root', ownerRef: configuration.rootNodeKey,
        contextId: configuration.id, value: value.value, rawValue: value.rawValue, exactDecimal: value.exactDecimal,
        unit: definitionMap.get(key)?.unit ?? undefined, valueState: value.state, evidenceRefs: configuration.sourceRecordIds, sourceFieldKey: value.sourceFieldKey }) }
  }
  const configurationMap = new Map(input.configurations.map(c => [c.id, c]))
  for (const node of input.nodes) {
    yield { kind: 'node', key: node.nodeKey, configurationId: node.configurationId, parentKey: node.parentNodeKey, payload: jsonObject(node) }
    const plant = configurationMap.get(node.configurationId)!.sourceIdentity.plant
    for (const [values, ownerKind, ownerRef] of [
      [node.featureValues, 'material', `${plant}:${node.materialNumber}`],
      [node.parentFeatureValues, node.level === 1 ? 'root' : 'node_instance', node.parentNodeKey]
    ] as const) for (const [key, value] of Object.entries(values)) yield { kind: 'value', key: `${node.nodeKey}:${key}`, configurationId: node.configurationId,
      payload: jsonObject({ definitionRef: key, assignmentRef: key, ownerKind, ownerRef, contextId: node.configurationId,
        value, rawValue: value, valueState: value ? 'observed' : 'missing', evidenceRefs: [node.sourceRecordId] }) }
  }
  for (const material of input.materials) yield { kind: 'material', key: `${material.plant}:${material.materialNumber}`, payload: jsonObject(material) }
  for (const feature of input.features.filter(f => f.semanticStatus === 'source_defined' && f.ownerKind !== 'root')) {
    for (const observed of feature.observedValues) yield { kind: 'description', key: `${feature.key}:${importDigest(observed.value)}`,
      payload: jsonObject({ definitionRef: feature.key, text: observed.value, textHash: importDigest(observed.value),
        occurrenceCount: observed.occurrenceCount, status: 'review_required', fragments: [{ start: 0, end: observed.value.length,
          text: observed.value, status: 'unprocessed' }] }) }
  }
}

function withDescriptionDefinitions(model: SuperBomModel): SuperBomModel {
  const evidenceIds = model.sourceEvidence.filter(e => e.sourceType === 'source_file').map(e => e.id)
  if (!model.objectClasses.some(c => c.key === 'source_object')) model.objectClasses.push({ key: 'source_object', revision: 1, name: '来源对象', featureDefinitionRefs: [], evidenceIds })
  for (const definition of atomicDescriptionDefinitions) {
    const category = `description_${definition.categoryKey}`
    if (!model.requirementCategories.some(c => c.code === category)) model.requirementCategories.push({ code: category, name: requirementCategoryLabel(category), position: model.requirementCategories.length, evidenceIds })
    if (!model.featureDefinitions.some(d => d.key === definition.key)) model.featureDefinitions.push({ ...definition, revision: 1, valueType: 'string', requirementCategoryCode: category,
      purposes: ['display'], aliases: [], options: [], optionValidation: 'warn', position: model.featureDefinitions.length, evidenceIds })
    if (!model.featureAssignments.some(a => a.key === definition.key)) model.featureAssignments.push({ key: definition.key, definitionRef: definition.key, definitionRevision: 1,
      ownerKind: 'object_class', ownerRef: 'source_object', required: false, matchPolicy: { mode: 'exact', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }, evidenceIds })
    const sourceClass = model.objectClasses.find(c => c.key === 'source_object')!
    if (!sourceClass.featureDefinitionRefs.includes(definition.key)) sourceClass.featureDefinitionRefs.push(definition.key)
  }
  return superBomModelSchema.parse(model)
}

export function descriptionCoverage(input: ParsedSuperBomImport): DescriptionCoverage[] {
  const expected = input.features.filter(f => f.ownerKind !== 'root').flatMap(f => f.observedValues.map(v => parseDescription(f.key, v.value, v.occurrenceCount)))
  if (!input.descriptionCoverage) return expected
  validateDescriptionCoverage(input.descriptionCoverage, expected)
  return input.descriptionCoverage
}
export type SemanticFactInput = { kind: 'description' | 'atomic_value'; key: string; descriptionKey: string; configurationId?: string; payload: JsonObject }
export function* semanticFacts(input: ParsedSuperBomImport, coverage = descriptionCoverage(input), model?: SuperBomModel): Generator<SemanticFactInput> {
  const map = new Map(coverage.map(row => [row.key, row]))
  for (const row of coverage) yield { kind: 'description', key: row.key, descriptionKey: row.key, payload: jsonObject(row) }
  const configurations = new Map(input.configurations.map(c => [c.id, c]))
  for (const node of input.nodes) {
    const configuration = configurations.get(node.configurationId)!
    for (const [values, ownerKind, ownerRef] of [
      [node.featureValues, 'material', `${configuration.sourceIdentity.plant}:${node.materialNumber}`],
      [node.parentFeatureValues, node.level === 1 ? 'root' : 'node_instance', node.parentNodeKey]
    ] as const) for (const [definitionRef, text] of Object.entries(values)) {
      if (!text) continue
      const descriptionKey = `${definitionRef}:${importDigest(text)}`, row = map.get(descriptionKey)
      if (!row) throw new Error(`description_occurrence_coverage_missing:${node.nodeKey}`)
      for (const fragment of row.fragments) {
        if (!['candidate', 'structured', 'identifier'].includes(fragment.status) || !fragment.definitionRef || fragment.value === undefined) continue
        const assignmentRef = fragment.assignmentRef ?? fragment.definitionRef
        if (model && !model.featureAssignments.some(a => a.key === assignmentRef && a.definitionRef === fragment.definitionRef)) throw new Error(`description_assignment_reference_invalid:${descriptionKey}:${fragment.start}`)
        yield { kind: 'atomic_value', key: `${node.nodeKey}:${definitionRef}:${fragment.start}`, descriptionKey, configurationId: node.configurationId,
          payload: jsonObject({ definitionRef: fragment.definitionRef, assignmentRef, ownerKind, ownerRef, contextId: node.configurationId,
            occurrenceNodeKey: node.nodeKey, value: fragment.value, rawValue: fragment.text, unit: fragment.unit,
            valueState: row.status === 'reviewed' ? 'confirmed' : 'derived', reviewStatus: row.status,
            sourceFieldKey: input.features.find(f => f.key === definitionRef)!.sourceFieldKey, sourceRecordId: node.sourceRecordId,
            evidenceRefs: [node.sourceRecordId], descriptionKey, start: fragment.start, end: fragment.end,
            objectClassRef: row.objectClassRef, componentRoleRef: row.componentRoleRef }) }
      }
    }
  }
}

export function semanticSummary(coverage: DescriptionCoverage[]) {
  return { descriptionTexts: coverage.length, pendingDescriptionTexts: coverage.filter(row => row.status !== 'reviewed').length,
    unprocessedFragments: coverage.reduce((n, row) => n + row.fragments.filter(f => f.status === 'unprocessed').length, 0),
    candidateFragments: coverage.reduce((n, row) => n + row.fragments.filter(f => f.status === 'candidate').length, 0),
    semanticStatus: coverage.every(row => row.status === 'reviewed') ? 'reviewed' : 'review_required',
    coverageHash: importDigest(JSON.stringify([...coverage].sort((a,b) => a.key.localeCompare(b.key)))) }
}

import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import { BomMaterialMaster } from '../../entities'
import type {
  BomOntologyEntityInput,
  BomOntologyJsonObject,
  BomOntologyJsonValue,
  BomOntologyPublishRequest,
  BomOntologyRelationInput
} from '../../ontology-projection.types'
import { MaterialCatalogService } from '../catalog/material-catalog.service'
import {
  BOM_MATERIAL_ONTOLOGY_BASE_IRI,
  BOM_MATERIAL_ONTOLOGY_DATASET_RESOURCE_ID,
  BOM_MATERIAL_ONTOLOGY_DEFINITION_ID,
  BOM_MATERIAL_ONTOLOGY_PARTITION_KEY,
  BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
  BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST
} from '../catalog/material-ontology-definition'
import type { MaterialNormalizedValue, MaterialScope } from '../contracts'
import {
  MaterialAttributeValue,
  MaterialIdentityDecision,
  MaterialRelation,
  SourceMaterialRecord
} from '../entities'
import { MaterialOntologyUoseClient } from './material-ontology-uose.client'

export type MaterialOntologyProjectionReceipt = {
  definition: Awaited<ReturnType<MaterialOntologyUoseClient['syncDefinition']>>
  resourceId: string
  partitionKey: string
  snapshotId: string
  graphVersion: string
  ontologyId: string
  counts: {
    canonicalMaterials: number
    categories: number
    attributeDefinitions: number
    sourceRecords: number
    identityDecisions: number
    priceConditions: number
    matchDecisions: number
    entities: number
    relations: number
    triples: number
  }
  warnings: string[]
}

@Injectable()
export class MaterialOntologyProjectorService {
  constructor(
    @InjectRepository(BomMaterialMaster)
    private readonly materialRepository: Repository<BomMaterialMaster>,
    @InjectRepository(MaterialAttributeValue)
    private readonly materialAttributeRepository: Repository<MaterialAttributeValue>,
    @InjectRepository(SourceMaterialRecord)
    private readonly sourceRecordRepository: Repository<SourceMaterialRecord>,
    @InjectRepository(MaterialIdentityDecision)
    private readonly identityDecisionRepository: Repository<MaterialIdentityDecision>,
    @InjectRepository(MaterialRelation)
    private readonly relationRepository: Repository<MaterialRelation>,
    private readonly catalogService: MaterialCatalogService,
    private readonly uoseClient: MaterialOntologyUoseClient
  ) {}

  async project(scope: MaterialScope, options: { confirmDefinitionOverwrite: boolean }) {
    const definition = await this.uoseClient.syncDefinition(scope, {
      confirmOverwrite: options.confirmDefinitionOverwrite
    })
    const payload = await this.buildProjection(scope)
    const published = await this.uoseClient.publishPartition(
      scope,
      BOM_MATERIAL_ONTOLOGY_DATASET_RESOURCE_ID,
      BOM_MATERIAL_ONTOLOGY_PARTITION_KEY,
      payload.request
    )
    return {
      definition,
      resourceId: published.resourceId,
      partitionKey: published.partitionKey ?? BOM_MATERIAL_ONTOLOGY_PARTITION_KEY,
      snapshotId: published.snapshotId,
      graphVersion: published.graphVersion,
      ontologyId: published.ontologyId,
      counts: {
        ...payload.domainCounts,
        entities: published.counts.entities,
        relations: published.counts.relations,
        triples: published.counts.triples
      },
      warnings: published.warnings
    } satisfies MaterialOntologyProjectionReceipt
  }

  async buildProjection(scope: MaterialScope) {
    const context = await this.catalogService.getPublishedContext(scope)
    const materials = await this.materialRepository.find({
      where: { ...scopeWhere(scope), governanceStatus: 'published', status: 'active' },
      order: { materialNo: 'ASC', id: 'ASC' },
      take: 100_000
    })
    const materialIds = materials.flatMap((item) => item.id ? [item.id] : [])
    const [attributeValues, sourceRecords, materialRelations] = materialIds.length
      ? await Promise.all([
          this.materialAttributeRepository.find({
            where: { ...scopeWhere(scope), materialMasterId: In(materialIds) },
            order: { materialMasterId: 'ASC', attributeCode: 'ASC' }
          }),
          this.sourceRecordRepository.find({
            where: { ...scopeWhere(scope), materialMasterId: In(materialIds), mappingStatus: 'mapped' },
            order: { externalKey: 'ASC', id: 'ASC' }
          }),
          this.relationRepository.find({
            where: { ...scopeWhere(scope), sourceMaterialId: In(materialIds), status: 'approved' },
            order: { sourceMaterialId: 'ASC', targetMaterialId: 'ASC' }
          })
        ])
      : [[], [], []]

    const materialIdSet = new Set(materialIds)
    const sourceRecordIds = sourceRecords.flatMap((item) => item.id ? [item.id] : [])
    const identityDecisions = sourceRecordIds.length
      ? await this.identityDecisionRepository.find({
          where: { ...scopeWhere(scope), sourceRecordId: In(sourceRecordIds), status: 'approved' },
          order: { decidedAt: 'ASC', id: 'ASC' }
        })
      : []
    const valuesByMaterial = new Map<string, MaterialAttributeValue[]>()
    for (const item of attributeValues) {
      valuesByMaterial.set(item.materialMasterId, [
        ...(valuesByMaterial.get(item.materialMasterId) ?? []),
        item
      ])
    }
    const categoryById = new Map(context.categories.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const categoryByCode = new Map(context.categories.map((item) => [item.code, item]))
    const attributeById = new Map(context.attributes.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    const codeSetById = new Map(context.codeSets.flatMap((item) => item.id ? [[item.id, item.code] as const] : []))
    const entities: BomOntologyEntityInput[] = []
    const relations: BomOntologyRelationInput[] = []

    for (const category of [...context.categories].sort((a, b) => a.code.localeCompare(b.code))) {
      const parent = category.parentId ? categoryById.get(category.parentId) : undefined
      entities.push(ontologyEntity('material_category', category.code, `${category.code} · ${category.nameZh}`, {
        code: category.code,
        path: category.path,
        name_zh: category.nameZh,
        name_en: category.nameEn,
        parent_code: parent?.code,
        analog_group_code: category.analogGroupCode,
        depth: category.depth,
        leaf: category.leaf,
        ontology_version: context.release.version
      }, `bom.material_category:${category.id ?? category.code}`, category.synonyms))
      if (parent) {
        relations.push(ontologyRelation('parent_category', 'material_category', category.code, 'material_category', parent.code))
      }
    }

    for (const definition of [...context.attributes].sort((a, b) => a.code.localeCompare(b.code))) {
      entities.push(ontologyEntity('attribute_definition', definition.code, `${definition.code} · ${definition.nameZh}`, {
        code: definition.code,
        name_zh: definition.nameZh,
        name_en: definition.nameEn,
        group_code: definition.groupCode,
        data_type: definition.dataType,
        dimension_code: definition.dimensionCode,
        standard_unit_code: definition.standardUnitCode,
        code_set_code: definition.codeSetId ? codeSetById.get(definition.codeSetId) : undefined,
        synonyms: definition.synonyms,
        ontology_version: context.release.version
      }, `bom.material_attribute_definition:${definition.id ?? definition.code}`, definition.synonyms))
    }

    for (const policy of context.policies) {
      const category = categoryById.get(policy.categoryId)
      const definition = attributeById.get(policy.attributeDefinitionId)
      if (!category || !definition) continue
      relations.push(ontologyRelation(
        'governs_attribute',
        'material_category',
        category.code,
        'attribute_definition',
        definition.code,
        {
          required: policy.required,
          match_role: policy.matchRole,
          operator: policy.operator,
          weight: policy.weight,
          missing_policy: policy.missingPolicy,
          absolute_tolerance: policy.absoluteTolerance,
          relative_tolerance: policy.relativeTolerance,
          embedding_views: policy.embeddingViews
        }
      ))
    }

    for (const material of materials) {
      const materialId = requireId(material.id, 'canonical material')
      const normalizedAttributes = Object.fromEntries(
        (valuesByMaterial.get(materialId) ?? []).map((item) => [
          item.attributeCode,
          ontologyValue(item.normalizedValue)
        ])
      )
      entities.push(ontologyEntity('canonical_material', materialId, materialDisplayName(material), {
        material_no: material.materialNo,
        canonical_name: material.materialName ?? material.materialNo ?? materialId,
        specification: material.specification,
        material_kind: material.materialKind,
        primary_category_code: material.primaryCategoryCode ?? material.category,
        base_unit_code: material.baseUnitCode ?? material.unit,
        governance_status: material.governanceStatus ?? 'published',
        canonical_revision: material.canonicalRevision ?? 1,
        ontology_version: material.ontologyVersion ?? context.release.version,
        quality_score: material.qualityScore,
        normalized_fingerprint: material.normalizedFingerprint,
        classification_assignments: material.classificationAssignments,
        ...normalizedAttributes
      }, `bom.material_master:${materialId}`, material.aliases ?? []))
      const categoryCode = material.primaryCategoryCode ?? material.category
      if (categoryCode && categoryByCode.has(categoryCode)) {
        relations.push(ontologyRelation('classified_as', 'canonical_material', materialId, 'material_category', categoryCode))
      }
    }

    for (const record of sourceRecords) {
      const recordId = requireId(record.id, 'source material record')
      const materialId = record.materialMasterId
      if (!materialId || !materialIdSet.has(materialId)) continue
      entities.push(ontologyEntity('source_material_record', recordId, `${record.sourceObject} · ${record.externalKey}`, {
        source_system_id: record.sourceSystemId,
        source_object: record.sourceObject,
        external_key: record.externalKey,
        content_hash: record.contentHash,
        mapping_status: record.mappingStatus,
        mapping_confidence: record.mappingConfidence,
        revision: record.revision
      }, `bom.source_material_record:${recordId}`))
      relations.push(ontologyRelation('represents', 'source_material_record', recordId, 'canonical_material', materialId))
    }

    for (const decision of identityDecisions) {
      const decisionId = requireId(decision.id, 'material identity decision')
      const materialId = decision.canonicalMaterialId
      if (!materialId || !materialIdSet.has(materialId)) continue
      entities.push(ontologyEntity('material_identity_decision', decisionId, `${decision.decisionType} · ${decision.sourceRecordId}`, {
        source_record_id: decision.sourceRecordId,
        canonical_material_id: materialId,
        decision_type: decision.decisionType,
        confidence: decision.confidence,
        status: decision.status,
        source_record_revision: decision.sourceRecordRevision,
        canonical_revision: decision.canonicalRevision,
        rationale: decision.rationale,
        decided_by_id: decision.decidedById,
        decided_at: decision.decidedAt.toISOString(),
        revision: decision.revision
      }, `bom.material_identity_decision:${decisionId}`))
      relations.push(ontologyRelation('has_identity_decision', 'source_material_record', decision.sourceRecordId, 'material_identity_decision', decisionId))
      relations.push(ontologyRelation('resolves_identity_as', 'material_identity_decision', decisionId, 'canonical_material', materialId))
    }

    for (const relation of materialRelations) {
      if (!materialIdSet.has(relation.targetMaterialId)) continue
      relations.push(ontologyRelation(
        relation.relationType,
        'canonical_material',
        relation.sourceMaterialId,
        'canonical_material',
        relation.targetMaterialId,
        {
          status: relation.status,
          confidence: relation.confidence,
          application_conditions: relation.applicationConditions,
          rationale: relation.rationale,
          revision: relation.revision
        }
      ))
    }

    const projectionHash = createHash('sha256')
      .update(JSON.stringify({ entities, relations }))
      .digest('hex')
    const request: BomOntologyPublishRequest = {
      sourcePlugin: 'bom',
      domainKey: 'material-ontology',
      sourceVersion: `${context.release.version}.${projectionHash.slice(0, 16)}`,
      manifest: BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST,
      resourceDescriptor: {
        role: 'business_object',
        displayName: `企业标准物料 · ${context.release.version}`,
        businessObjectType: 'canonical_material_catalog',
        businessObjectKey: BOM_MATERIAL_ONTOLOGY_PARTITION_KEY,
        description: `企业物料本体 ${context.release.version} 的组织级可重建实例投影。`
      },
      datasetDescriptor: {
        role: 'dataset',
        displayName: '企业物料本体数据集',
        description: '按组织维护的标准物料、分类属性、来源映射和已确认物料关系。'
      },
      semanticContext: jsonObject({
        ontologyDefinition: {
          adapterId: BOM_MATERIAL_ONTOLOGY_DEFINITION_ID,
          definitionResourceId: BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
          semanticVersion: context.release.version,
          baseIri: BOM_MATERIAL_ONTOLOGY_BASE_IRI
        },
        projection: {
          authoritativeSource: 'bom-plugin-database',
          mode: 'canonical-read-model',
          replaceSemantics: 'organization-partition'
        },
        ontologyReleaseId: context.release.id,
        ontologyVersion: context.release.version,
        contentHash: projectionHash
      }),
      entities,
      relations,
      actions: []
    }
    return {
      request,
      domainCounts: {
        canonicalMaterials: materials.length,
        categories: context.categories.length,
        attributeDefinitions: context.attributes.length,
        sourceRecords: sourceRecords.length,
        identityDecisions: identityDecisions.length,
        priceConditions: 0,
        matchDecisions: 0
      }
    }
  }
}

function ontologyEntity(
  entityTypeCode: string,
  externalKey: string,
  displayName: string,
  attributes: Record<string, unknown>,
  provenanceRef: string,
  aliases: string[] = []
): BomOntologyEntityInput {
  return {
    entityTypeCode,
    externalKey,
    displayName,
    currentStateCode: 'active',
    attributes: jsonObject(attributes),
    ...(aliases.length ? { aliases: [...new Set(aliases.map((item) => item.trim()).filter(Boolean))].slice(0, 50) } : {}),
    provenance: [{ source: 'resource_instance', ref: provenanceRef }]
  }
}

function ontologyRelation(
  relationTypeCode: string,
  sourceEntityTypeCode: string,
  sourceExternalKey: string,
  targetEntityTypeCode: string,
  targetExternalKey: string,
  attributes: Record<string, unknown> = {}
): BomOntologyRelationInput {
  const normalizedAttributes = jsonObject(attributes)
  return {
    relationTypeCode,
    source: { entityTypeCode: sourceEntityTypeCode, externalKey: sourceExternalKey },
    target: { entityTypeCode: targetEntityTypeCode, externalKey: targetExternalKey },
    ...(Object.keys(normalizedAttributes).length ? { attributes: normalizedAttributes } : {})
  }
}

function ontologyValue(value: MaterialNormalizedValue): unknown {
  switch (value.kind) {
    case 'text': return value.value
    case 'number': return value.value
    case 'boolean': return value.value
    case 'enum': return value.code
    case 'range':
    case 'tolerance':
    case 'list': return value
  }
}

function jsonObject(value: Record<string, unknown>): BomOntologyJsonObject {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    const normalized = jsonValue(item)
    return normalized === undefined ? [] : [[key, normalized] as const]
  }))
}

function jsonValue(value: unknown): BomOntologyJsonValue | undefined {
  if (value === undefined) return undefined
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.flatMap((item) => {
    const normalized = jsonValue(item)
    return normalized === undefined ? [] : [normalized]
  })
  if (typeof value === 'object') return jsonObject(value as Record<string, unknown>)
  return String(value)
}

function materialDisplayName(material: BomMaterialMaster) {
  const materialNo = material.materialNo?.trim()
  const name = material.materialName?.trim()
  return materialNo && name ? `${materialNo} · ${name}` : name || materialNo || requireId(material.id, 'canonical material')
}

function scopeWhere(scope: MaterialScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function requireId(value: string | undefined, label: string) {
  if (!value) throw new Error(`${label} id is unavailable`)
  return value
}

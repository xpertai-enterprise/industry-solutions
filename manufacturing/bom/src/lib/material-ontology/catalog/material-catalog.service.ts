import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, IsNull, Repository } from 'typeorm'
import type { MaterialScope } from '../contracts'
import {
  MaterialAttributeDefinition,
  MaterialCategory,
  MaterialCategoryAttributePolicy,
  MaterialCodeSet,
  MaterialCodeValue,
  MaterialOntologyRelease,
  MaterialOntologyChangeProposal,
  MaterialSynonym
} from '../entities'
import { MATERIAL_ONTOLOGY_MANIFEST } from './material-ontology.manifest'

@Injectable()
export class MaterialCatalogService {
  constructor(
    @InjectRepository(MaterialOntologyRelease)
    private readonly releaseRepository: Repository<MaterialOntologyRelease>,
    @InjectRepository(MaterialOntologyChangeProposal)
    private readonly changeProposalRepository: Repository<MaterialOntologyChangeProposal>,
    @InjectRepository(MaterialCategory)
    private readonly categoryRepository: Repository<MaterialCategory>,
    @InjectRepository(MaterialAttributeDefinition)
    private readonly attributeRepository: Repository<MaterialAttributeDefinition>,
    @InjectRepository(MaterialCodeSet)
    private readonly codeSetRepository: Repository<MaterialCodeSet>,
    @InjectRepository(MaterialCodeValue)
    private readonly codeValueRepository: Repository<MaterialCodeValue>,
    @InjectRepository(MaterialCategoryAttributePolicy)
    private readonly policyRepository: Repository<MaterialCategoryAttributePolicy>,
    @InjectRepository(MaterialSynonym)
    private readonly synonymRepository: Repository<MaterialSynonym>
  ) {}

  async ensureBaseline(scope: MaterialScope) {
    const existing = await this.releaseRepository.findOne({
      where: { ...scopeWhere(scope), version: MATERIAL_ONTOLOGY_MANIFEST.version }
    })
    if (existing) return existing
    return this.releaseRepository.manager.transaction(async (manager) => {
      const releaseRepo = manager.getRepository(MaterialOntologyRelease)
      const categoryRepo = manager.getRepository(MaterialCategory)
      const attributeRepo = manager.getRepository(MaterialAttributeDefinition)
      const codeSetRepo = manager.getRepository(MaterialCodeSet)
      const codeValueRepo = manager.getRepository(MaterialCodeValue)
      const policyRepo = manager.getRepository(MaterialCategoryAttributePolicy)
      const synonymRepo = manager.getRepository(MaterialSynonym)
      const now = new Date()
      const release = await releaseRepo.save(releaseRepo.create({
        ...scopeEntity(scope),
        version: MATERIAL_ONTOLOGY_MANIFEST.version,
        status: 'published',
        revision: 1,
        contentHash: manifestHash(),
        changeSummary: 'ISO 8000 aligned enterprise material ontology baseline',
        publishedById: scope.userId,
        publishedAt: now
      }))
      const releaseId = requireId(release.id, 'material ontology release')
      const categoryByCode = new Map<string, MaterialCategory>()
      for (const item of MATERIAL_ONTOLOGY_MANIFEST.categories) {
        const parent = item.parentCode ? categoryByCode.get(item.parentCode) : undefined
        const saved = await categoryRepo.save(categoryRepo.create({
          ...scopeEntity(scope),
          releaseId,
          code: item.code,
          path: item.code,
          nameZh: item.nameZh,
          nameEn: item.nameEn,
          parentId: parent?.id,
          depth: item.code.split('.').length - 1,
          leaf: item.leaf ?? false,
          analogGroupCode: item.analogGroupCode,
          status: 'active',
          synonyms: [...(item.synonyms ?? [])]
        }))
        categoryByCode.set(item.code, saved)
      }
      const codeSetByCode = new Map<string, MaterialCodeSet>()
      for (const item of MATERIAL_ONTOLOGY_MANIFEST.codeSets) {
        const codeSet = await codeSetRepo.save(codeSetRepo.create({
          ...scopeEntity(scope),
          releaseId,
          code: item.code,
          nameZh: item.nameZh,
          nameEn: item.nameEn,
          active: true
        }))
        codeSetByCode.set(item.code, codeSet)
        await codeValueRepo.save(item.values.map((value, index) => codeValueRepo.create({
          ...scopeEntity(scope),
          codeSetId: requireId(codeSet.id, `code set ${item.code}`),
          code: value.code,
          labelZh: value.labelZh,
          labelEn: value.labelEn,
          sortOrder: index,
          active: true
        })))
      }
      const attributeByCode = new Map<string, MaterialAttributeDefinition>()
      for (const item of MATERIAL_ONTOLOGY_MANIFEST.attributes) {
        const saved = await attributeRepo.save(attributeRepo.create({
          ...scopeEntity(scope),
          releaseId,
          code: item.code,
          nameZh: item.nameZh,
          nameEn: item.nameEn,
          groupCode: item.groupCode,
          dataType: item.dataType,
          dimensionCode: item.dimensionCode,
          standardUnitCode: item.standardUnitCode,
          codeSetId: item.codeSetCode ? requireId(codeSetByCode.get(item.codeSetCode)?.id, `code set ${item.codeSetCode}`) : undefined,
          synonyms: [...(item.synonyms ?? [])],
          active: true,
          validFrom: now
        }))
        attributeByCode.set(item.code, saved)
      }
      for (const item of MATERIAL_ONTOLOGY_MANIFEST.policies) {
        const category = categoryByCode.get(item.categoryCode)
        const attribute = attributeByCode.get(item.attributeCode)
        if (!category?.id || !attribute?.id) throw new Error(`Invalid material ontology policy ${item.categoryCode}/${item.attributeCode}`)
        await policyRepo.save(policyRepo.create({
          ...scopeEntity(scope),
          releaseId,
          categoryId: category.id,
          attributeDefinitionId: attribute.id,
          required: item.required,
          matchRole: item.matchRole,
          operator: item.operator,
          weight: item.weight,
          missingPolicy: item.missingPolicy,
          absoluteTolerance: item.absoluteTolerance,
          relativeTolerance: item.relativeTolerance,
          embeddingViews: [...item.embeddingViews]
        }))
      }
      const synonyms = [
        ...MATERIAL_ONTOLOGY_MANIFEST.categories.flatMap((item) => (item.synonyms ?? []).map((term) => ({ kind: 'category' as const, term, targetCode: item.code }))),
        ...MATERIAL_ONTOLOGY_MANIFEST.attributes.flatMap((item) => (item.synonyms ?? []).map((term) => ({ kind: 'attribute' as const, term, targetCode: item.code }))),
        ...MATERIAL_ONTOLOGY_MANIFEST.codeSets.flatMap((codeSet) => codeSet.values.flatMap((value) => {
          const attributeScopes = MATERIAL_ONTOLOGY_MANIFEST.attributes.filter((attribute) => attribute.codeSetCode === codeSet.code)
          return attributeScopes.flatMap((attribute) => [value.labelZh, value.labelEn, ...(value.synonyms ?? [])].map((term) => ({
            kind: 'enum_value' as const,
            term,
            targetCode: value.code,
            attributeScope: attribute.code
          })))
        }))
      ]
      await synonymRepo.save(synonyms.map((item) => synonymRepo.create({
        ...scopeEntity(scope),
        releaseId,
        kind: item.kind,
        term: item.term,
        normalizedTerm: normalizeTerm(item.term),
        targetCode: item.targetCode,
        attributeScope: 'attributeScope' in item ? item.attributeScope : undefined,
        locale: 'zh-Hans',
        priority: 100,
        status: 'approved',
        confidence: 1,
        source: 'ontology'
      })))
      return release
    })
  }

  async getPublishedContext(scope: MaterialScope) {
    const release = await this.releaseRepository.findOne({
      where: { ...scopeWhere(scope), status: 'published' },
      order: { publishedAt: 'DESC', createdAt: 'DESC' }
    }) ?? await this.ensureBaseline(scope)
    const releaseId = requireId(release.id, 'published material ontology release')
    const [categories, attributes, policies, synonyms, codeSets] = await Promise.all([
      this.categoryRepository.find({ where: { ...scopeWhere(scope), releaseId, status: 'active' } }),
      this.attributeRepository.find({ where: { ...scopeWhere(scope), releaseId, active: true } }),
      this.policyRepository.find({ where: { ...scopeWhere(scope), releaseId } }),
      this.synonymRepository.find({ where: { ...scopeWhere(scope), releaseId, status: 'approved' } }),
      this.codeSetRepository.find({ where: { ...scopeWhere(scope), releaseId, active: true } })
    ])
    const codeSetIds = codeSets.flatMap((item) => item.id ? [item.id] : [])
    const codeValues = codeSetIds.length
      ? await this.codeValueRepository.find({ where: { ...scopeWhere(scope), codeSetId: In(codeSetIds), active: true } })
      : []
    return { release, categories, attributes, policies, synonyms, codeSets, codeValues }
  }

  async reviewChangeProposal(
    scope: MaterialScope,
    proposalId: string,
    baseRevision: number,
    accepted: boolean
  ) {
    const proposal = await this.changeProposalRepository.findOne({ where: { ...scopeWhere(scope), id: proposalId } })
    if (!proposal) throw new Error('Material ontology change proposal was not found')
    if (proposal.revision !== baseRevision) throw new Error('Material ontology change proposal revision is stale')
    if (proposal.status === 'published') throw new Error('A published ontology change proposal cannot be reviewed again')
    proposal.status = accepted ? 'accepted_for_release' : 'rejected'
    proposal.reviewedById = scope.userId
    proposal.reviewedAt = new Date()
    proposal.revision += 1
    return this.changeProposalRepository.save(proposal)
  }
}

export function normalizeTerm(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function manifestHash() {
  return createHash('sha256').update(JSON.stringify(MATERIAL_ONTOLOGY_MANIFEST)).digest('hex')
}

function scopeWhere(scope: MaterialScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: MaterialScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, createdById: scope.userId }
}

function requireId(id: string | undefined, label: string) {
  if (!id) throw new Error(`${label} id is unavailable`)
  return id
}

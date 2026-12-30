import { In } from 'typeorm'
import { z } from 'zod/v3'
import { scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { getSuperBomFeatures, superBomModelSchema } from '../../domain/super-bom-model'
import type { LifecycleScope } from '../../domain/types'
import { TechnicalBomLineEntity } from '../../infrastructure/entities'
import type { DocumentBomKind } from '../contracts'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import type { DocumentBomStore } from './document-bom.store'
import { publicStudioSchema } from './public-studio-contract'
import { readStudioBootstrap } from './studio-bootstrap'
import { STUDIO_TREE_PAGE_SIZE } from './studio-tree-page'

// Compact snapshots omit assignments. Never interpret a broken assignment as a definition key.
const definitionSnapshot = z.object({
  featureAssignments: z.undefined(),
  featureDefinitions: z.array(z.object({ key: z.string(), name: z.string(), unit: z.string().optional() }))
})
const featureContext = z.object({
  model: z.union([
    definitionSnapshot.transform(snapshot => snapshot.featureDefinitions),
    superBomModelSchema.transform(getSuperBomFeatures)
  ])
})
const observations = z.object({ observations: z.array(z.unknown()) })
const field = z.object({ featureKey: z.string(), value: z.union([z.string(), z.number().finite(), z.boolean()]), unit: z.string().optional() })

/** Only named engineering values from the current feature artifact are public. */
export function publicFeatureValues(context: unknown, features: unknown) {
  const parsed = featureContext.safeParse(context)
  const values = observations.safeParse(features)
  if (!parsed.success || !values.success) return []
  const fields = new Map(parsed.data.model.map(item => [item.key, item]))
  return values.data.observations.flatMap(item => {
    const result = field.safeParse(item)
    if (!result.success) return []
    const definition = fields.get(result.data.featureKey)
    if (!definition) return []
    const unit = result.data.unit || definition.unit
    return [{ name: definition.name, value: result.data.value, ...(unit ? { unit } : {}) }]
  })
}

export async function readPublicStudio(store: DocumentBomStore, scope: LifecycleScope, kind: DocumentBomKind, caseId: string,
  input: { page: number; productLineId?: string; bomPage: number }) {
  const overview = await readStudioBootstrap(store, scope, kind, caseId, input.page, input.productLineId)
  const { products, page, pageSize, total } = overview
  const summary = { case: overview.case, products, page, pageSize, total }
  const selectedId = input.productLineId ?? products[0]?.id
  if (!selectedId) return publicStudioSchema.parse({ ...summary, selectedId: null, features: [], bom: null })
  if (!products.some(product => product.id === selectedId)) throw new DomainRuleViolation('product_not_found', '当前项目没有此产品。')

  const manager = store.dataSource.manager
  const product = await manager.getRepository(LifecycleCaseProductEntity).findOne({
    where: scopedWhere<LifecycleCaseProductEntity>(scope, { id: selectedId, caseId }), select: { artifacts: true }
  })
  if (!product) throw new DomainRuleViolation('product_not_found', '当前项目没有此产品。')
  const pointers = product.artifacts
  const ids = [pointers.context, pointers.features, pointers.bom].filter((id): id is string => !!id)
  const rows = ids.length ? await manager.getRepository(DocumentBomArtifactEntity).find({
    where: scopedWhere<DocumentBomArtifactEntity>(scope, { caseId, productLineId: selectedId, id: In(ids) }),
    select: { id: true, kind: true, payload: true }
  }) : []
  const current = (kind: 'context' | 'features' | 'bom') => rows.find(row => row.kind === kind && row.id === pointers[kind])?.payload
  const features = publicFeatureValues(current('context'), current('features'))
  const bomId = z.object({ technicalBomId: z.string().uuid() }).safeParse(current('bom'))
  if (!bomId.success) return publicStudioSchema.parse({ ...summary, selectedId, features, bom: null })

  const [lines, count] = await manager.getRepository(TechnicalBomLineEntity).findAndCount({
    where: scopedWhere<TechnicalBomLineEntity>(scope, { caseId, productLineId: selectedId, technicalBomId: bomId.data.technicalBomId, status: 'active' }),
    select: { level: true, materialName: true, materialNo: true, quantity: true, unit: true },
    order: { level: 'ASC', lineKey: 'ASC' },
    skip: (input.bomPage - 1) * STUDIO_TREE_PAGE_SIZE, take: STUDIO_TREE_PAGE_SIZE
  })
  return publicStudioSchema.parse({ ...summary, selectedId, features,
    bom: { page: input.bomPage, pageSize: STUDIO_TREE_PAGE_SIZE, total: count, lines } })
}

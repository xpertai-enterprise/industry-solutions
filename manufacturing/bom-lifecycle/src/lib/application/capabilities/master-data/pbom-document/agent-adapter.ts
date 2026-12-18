import { getSuperBomFeatures } from '../../../../domain/super-bom-model'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import type { LifecycleScope } from '../../../../domain/types'
import { parseSuperBomModel, type SuperBomModel } from '../../../../domain/super-bom-model'
import { PbomDocumentImportEntity, PbomDocumentDraftEntity } from '../../../../infrastructure/entities/pbom-document.entities'
import { PbomRootEntity, SuperBomVersionEntity } from '../../../../infrastructure/entities'
import { scopedWhere } from '../../../core/scope'
import { PbomDocumentImportService } from './import.service'
import * as schema from './agent-contracts'
import type { ImportEvidence } from './contracts'
import { digest } from './source'
import { deterministicRequestId, draftRef, parseDraftRef, resolveAgentEvidence, evidenceRef } from './agent-evidence'

export function componentMappings(model: SuperBomModel) {
  return model.nodes.map(node => {
    const classes = new Set<string>(); let current = node.objectClassRef
    while (current && !classes.has(current)) { classes.add(current); current = model.objectClasses.find(c => c.key === current)?.parentClassId }
    return { key: node.nodeKey, superBomNodeKey: node.nodeKey, componentRole: node.componentRoleRef, objectClassRef: node.objectClassRef,
      structureNodeType: node.nodeType, description: node.description,
      features: getSuperBomFeatures(model).filter(f => f.ownerKind === 'component_role' && f.ownerRef === node.componentRoleRef || f.ownerKind === 'structure_node' && f.ownerRef === node.nodeKey || f.ownerKind === 'object_class' && classes.has(f.ownerRef)).map(featureDefinition) }
  })
}
function featureDefinition(f: ReturnType<typeof getSuperBomFeatures>[number]) {
  return { ...f, key: f.key, name: f.name, type: f.valueType, ...(f.unit ? { unit: f.unit } : {}), ...(f.required ? { required: true } : {}), ...(f.options.length ? { options: f.options } : {}), ...(f.applicability && Object.keys(f.applicability).length ? { applicability: f.applicability } : {}) }
}
function receipt(result: ReturnType<PbomDocumentImportService['summary']>) {
  return { draft: draftRef(result.draftId, result.revision), status: result.status,
    nodeCount: result.nodeCount, featureCount: result.featureCount,
    ...(result.issues.length ? { issues: result.issues.slice(0, 20), issueCount: result.issues.length } : {}),
    ...(result.resultRootId ? { resultRootId: result.resultRootId } : {}),
    ...(result.indexWarning ? { indexWarning: result.indexWarning } : {}) }
}
function mappingCatalog(model: SuperBomModel) {
  return componentMappings(model).map(({ key, description, features }) => ({ key, description, features }))
}
/** Agent-facing business DTOs; strict concurrency, evidence and transactions stay in the domain service. */
export class PbomDocumentAgentAdapter {
  constructor(private readonly service: PbomDocumentImportService, private readonly scope: LifecycleScope, private readonly context: IAgentMiddlewareContext) {}
  async begin(knowledgebaseId: string, input: z.infer<typeof schema.begin>) {
    const result = await this.service.begin(this.scope, this.context, knowledgebaseId, {
      requestId: deterministicRequestId({ scope: this.scope, key: input.requestKey, importId: input.importId }),
      files: input.files, confirmed: true, changeSummary: input.authorization, importId: input.importId, inspectOnly: input.inspectOnly
    })
    if ('drafts' in result) return this.get({ importId: result.importId, offset: 0, limit: 50 })
    return { inspection: true, sources: result.sources.map((source, i) => ({ source: `S${i + 1}`, name: source.name, processor: source.processor, processors: source.providers.map(provider => provider.name) })) }
  }
  async read(input: z.infer<typeof schema.read>) {
    const run = await this.run(input.importId)
    let sourceId: string | undefined
    if (input.source) {
      const matches = run.sources.filter((s, i) => input.source === `S${i + 1}` || input.source === s.name)
      if (matches.length !== 1) throw new Error('请使用来源列表返回的 S1/S2 编号。')
      sourceId = matches[0].id
    }
    const result = await this.service.read(this.scope, this.context, { importId: input.importId, sourceId, offset: input.offset, limit: input.limit })
    if ('chunks' in result && result.chunks) {
      return { status: result.status, source: `S${run.sources.findIndex(s => s.id === result.sourceId) + 1}`, name: run.sources.find(s => s.id === result.sourceId)?.name, total: result.total, offset: result.offset,
        passages: result.chunks.map(c => ({ evidenceRef: evidenceRef(result.sourceId, c.id), text: c.text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim(), page: c.page })),
        nextOffset: result.offset + result.chunks.length < result.total ? result.offset + result.chunks.length : null }
    }
    return { status: result.status, source: 'sourceId' in result ? `S${run.sources.findIndex(s => s.id === result.sourceId) + 1}` : undefined,
      sources: run.sources.map((s, i) => ({ source: `S${i + 1}`, name: s.name })),
      message: 'message' in result ? result.message?.replace('requestId', 'requestKey') : undefined,
      retryAfterSeconds: 'retryAfterSeconds' in result ? result.retryAfterSeconds : undefined }
  }
  async prepare(input: z.infer<typeof schema.prepare>) {
    const run = await this.run(input.importId), target = input
    if (target.mode === 'new' && (!target.itemNumber || !target.name || !target.superBomVersionId)) throw new Error('新建产品需要 itemNumber、name、superBomVersionId。')
    if (target.mode !== 'new' && !target.baseRootId) throw new Error('更新需要精确的 baseRootId。')
    if (target.mode === 'new' && target.baseRootId) throw new Error('新建不能指定 baseRootId；更新请使用 replace/delta。')
    const base = target.mode !== 'new' ? await this.service.dataSource.getRepository(PbomRootEntity).findOneByOrFail(scopedWhere<PbomRootEntity>(this.scope, { id: target.baseRootId })) : undefined
    const identity = target.mode === 'new' ? { itemNumber: target.itemNumber!, name: target.name!, superBomVersionId: target.superBomVersionId! } : { itemNumber: base!.itemNumber, name: base!.name, superBomVersionId: base!.superBomVersionId }
    const result = await this.service.prepare(this.scope, {
      importId: input.importId, requestId: deterministicRequestId({ importId: input.importId, itemNumber: identity.itemNumber, mode: target.mode, baseRootId: base?.id }),
      mode: target.mode, itemNumber: identity.itemNumber, name: identity.name, superBomVersionId: identity.superBomVersionId,
      baseRootId: base?.id, expectedBaseRevision: base?.revision, sourceRevision: target.sourceRevision,
      evidence: resolveAgentEvidence(input.evidence, run.sources), changeSummary: `${target.mode} ${identity.itemNumber}`
    })
    const model = await this.model(identity.superBomVersionId)
    return { ...receipt(result), rootFeatures: getSuperBomFeatures(model).filter(f => f.ownerKind === 'root').map(featureDefinition), componentMappings: mappingCatalog(model) }
  }
  async nodes(input: z.infer<typeof schema.nodes>) {
    const current = await this.current(input.draft), mappings = componentMappings(await this.model(current.draft.superBomVersionId))
    const operations: z.infer<typeof import('./contracts').nodesSchema>['operations'] = []
    if (input.root) {
      const prior = this.existingNode(current.draft, input.root.nodeKey)
      const attributes = { ...prior?.attributes }
      for (const key of ['superBomNodeKey', 'componentRole', 'structureNodeType']) delete attributes[key]
      operations.push({ op: 'upsert', node: { ...prior, ...input.root, parentNodeKey: undefined, superBomNodeKey: undefined, componentRole: undefined, structureNodeType: undefined, attributes,
        itemNumber: current.draft.itemNumber, name: current.draft.name, evidence: resolveAgentEvidence(input.root.evidence, current.run.sources) } })
    }
    for (const component of input.components ?? []) {
      const mapping = mappings.find(m => m.key === component.mapping)
      if (!mapping) throw new Error(`组件 ${component.nodeKey} 的 mapping 必须选择：${mappings.map(m => m.key).join('、')}`)
      const { mapping: _key, evidence, ...node } = component
      operations.push({ op: 'upsert', node: { ...this.existingNode(current.draft, node.nodeKey), ...node, superBomNodeKey: mapping.superBomNodeKey, componentRole: mapping.componentRole, structureNodeType: mapping.structureNodeType, evidence: resolveAgentEvidence(evidence, current.run.sources) } })
    }
    for (const removed of input.remove ?? []) operations.push({ op: 'delete', ...removed, evidence: resolveAgentEvidence(removed.evidence, current.run.sources) })
    return receipt(await this.service.nodes(this.scope, { ...this.mutation('nodes', input), operations }, digest(input)))
  }
  async features(input: z.infer<typeof schema.features>) {
    const current = await this.current(input.draft)
    const resolve = (value: NonNullable<z.infer<typeof schema.features>['root']>[number], nodeKey?: string) => ({
      nodeKey, featureKey: value.key, value: value.value, evidence: resolveAgentEvidence(value.evidence, current.run.sources),
      resolutionEvidence: value.resolutionEvidence ? resolveAgentEvidence(value.resolutionEvidence, current.run.sources) : undefined
    })
    const features = [...(input.root ?? []).map(f => resolve(f)), ...(input.components ?? []).flatMap(n => n.values.map(f => resolve(f, n.nodeKey)))]
    return receipt(await this.service.features(this.scope, { ...this.mutation('features', input), features }))
  }
  async validate(input: z.infer<typeof schema.validate>) {
    const current = await this.current(input.draft)
    this.assertRevision(input.draft, current.draft)
    return receipt(await this.service.validate(this.scope, current.draft.id))
  }
  async finalize(input: z.infer<typeof schema.finalize>) {
    return receipt(await this.service.finalize(this.scope, this.mutation('finalize', input)))
  }
  async get(input: z.infer<typeof schema.get>) {
    const result = await this.service.get(this.scope, { importId: input.importId, draftId: input.draft ? parseDraftRef(input.draft).draftId : undefined, offset: input.offset, limit: input.limit })
    const run = await this.run(input.importId)
    return { importId: result.importId, status: result.status, stage: result.stage, error: result.error,
      sources: result.sources.map((s, i) => ({ source: `S${i + 1}`, name: s.name, read: s.readCount, total: s.total, error: s.error })),
      drafts: await Promise.all(result.drafts.map(async d => {
        if (!input.draft) return { ...receipt(this.service.summary({ ...d, receipts: [] })), nodeCount: d.nodeCount, featureCount: d.featureCount, itemNumber: d.itemNumber }
        const model = await this.model(d.superBomVersionId)
        return {
        ...receipt(this.service.summary({ ...d, receipts: [] })), nodeCount: d.nodeCount, featureCount: d.featureCount, changeCount: d.changeCount, itemNumber: d.itemNumber, name: d.name, mode: d.mode, sourceRevision: d.sourceRevision,
        rootFeatures: getSuperBomFeatures(model).filter(f => f.ownerKind === 'root').map(featureDefinition),
        componentMappings: mappingCatalog(model),
        nodes: d.nodes.map(n => ({ nodeKey: n.nodeKey, parentNodeKey: n.parentNodeKey, itemNumber: n.itemNumber, name: n.name, quantity: n.quantity, unit: n.unit, modelNode: n.superBomNodeKey, evidence: this.shortEvidence(n.evidence, run) })),
        features: d.features.map(f => ({ nodeKey: f.nodeKey, key: f.featureKey, value: f.value, evidence: this.shortEvidence(f.evidence, run) })), changes: d.changes
      }})), offset: result.offset, limit: result.limit }
  }
  private existingNode(draft: PbomDocumentDraftEntity, nodeKey: string) {
    // Optional SQL fields are null in copied revisions; the domain DTO uses absence.
    return Object.fromEntries(Object.entries(draft.nodes.find(n => n.nodeKey === nodeKey) ?? {}).filter(([, value]) => value != null)) as Partial<PbomDocumentDraftEntity['nodes'][number]>
  }
  private shortEvidence(evidence: ImportEvidence | undefined, run: PbomDocumentImportEntity) {
    return evidence && run.sources.some(s => s.id === evidence.sourceId) ? { ref: evidenceRef(evidence.sourceId, evidence.chunkId) } : undefined
  }
  private mutation(action: string, input: { draft: string }) {
    return { ...parseDraftRef(input.draft), idempotencyKey: `agent:${action}:${digest(input)}`, changeSummary: `Agent ${action}` }
  }
  private async current(ref: string) {
    const { draftId } = parseDraftRef(ref)
    const draft = await this.service.dataSource.getRepository(PbomDocumentDraftEntity).findOneByOrFail(scopedWhere<PbomDocumentDraftEntity>(this.scope, { id: draftId }))
    return { draft, run: await this.run(draft.importId) }
  }
  private assertRevision(ref: string, draft: PbomDocumentDraftEntity) {
    if (parseDraftRef(ref).expectedRevision !== draft.revision) throw new Error(`草稿已更新；请 get_document_import 获取最新 draft 引用。`)
  }
  private run(id: string) { return this.service.dataSource.getRepository(PbomDocumentImportEntity).findOneByOrFail(scopedWhere<PbomDocumentImportEntity>(this.scope, { id })) }
  private async model(id: string) {
    const version = await this.service.dataSource.getRepository(SuperBomVersionEntity).findOneByOrFail(scopedWhere<SuperBomVersionEntity>(this.scope, { id }))
    return parseSuperBomModel(version.model)
  }
}

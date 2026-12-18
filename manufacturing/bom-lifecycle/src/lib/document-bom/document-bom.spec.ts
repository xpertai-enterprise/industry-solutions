jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DOCUMENT_BOM_BLUEPRINTS, validateDocumentBomBlueprint, documentStudioViewKey, documentStudioKinds, documentUploadSourceTypes } from './blueprints'
import { documentBomSourceTypeSchema, productMutationSchema } from './contracts'
import { createDocumentBomPreview } from './preview'
import { documentProductWorkbenchLinks, resolveStudioLocation, studioNavigation } from './navigation'
import { DOCUMENT_BOM_NODE_TOOLS, DOCUMENT_BOM_ENGINEERING_TOOLS } from './tool-contracts'
import { FlowTemplateRegistry } from '../domain/flow-template.registry'
import { DOCUMENT_AGENT_TOOL_NAMES } from './runtime/capability-contracts'

describe('Document BOM preview contracts', () => {
  it('accepts drawings and other documents as supplements in every Studio without mixing primary entry types', () => {
    for (const blueprint of DOCUMENT_BOM_BLUEPRINTS) {
      const uploads = documentUploadSourceTypes(blueprint.kind)
      expect(uploads).toEqual([...blueprint.primarySourceTypes, 'drawing', 'other'])
      for (const type of uploads) expect(documentBomSourceTypeSchema.safeParse(type).success).toBe(true)
      expect(blueprint.primarySourceTypes).not.toContain('drawing')
      expect(blueprint.primarySourceTypes).not.toContain('other')
    }
    expect(documentUploadSourceTypes('contract')).not.toContain('technical_notice')
    expect(documentUploadSourceTypes('technical_notice')).not.toContain('contract')
    expect(documentBomSourceTypeSchema.safeParse('unsupported').success).toBe(false)
  })
  it('shares the contract/order surface and source types while isolating notices and retaining template identity', () => {
    expect(documentStudioKinds('contract')).toEqual(['contract', 'sales_order'])
    expect(documentStudioKinds('sales_order')).toEqual(['contract', 'sales_order'])
    expect(documentStudioKinds('technical_notice')).toEqual(['technical_notice'])
    const contract = DOCUMENT_BOM_BLUEPRINTS.find((blueprint) => blueprint.kind === 'contract')!
    const order = DOCUMENT_BOM_BLUEPRINTS.find((blueprint) => blueprint.kind === 'sales_order')!
    expect(contract.title.zh_Hans).toBe('合同/订单BOM工作台')
    expect(order.title).toEqual(contract.title)
    expect(order.primarySourceTypes).toEqual(contract.primarySourceTypes)
    expect(contract.primarySourceTypes).toContain('purchase_order')
    expect(contract.templateKey).not.toBe(order.templateKey)
    expect(documentBomSourceTypeSchema.parse('purchase_order')).toBe('purchase_order')
  })
  it('opens archived product links in the general Case and current products in their Studio tabs', () => {
    const archived = { xpertId: 'agent', viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench', selectionId: 'case', parameters: {} }
    expect(documentProductWorkbenchLinks('technical_notice', 'agent', 'case', 'line')).toEqual({ workbench: archived, historyWorkbench: archived })
    for (const kind of ['contract', 'sales_order'] as const) {
      const viewKey = 'bom_lifecycle_document_bom_studio_provider__bom_lifecycle_contract_bom_studio'
      expect(documentProductWorkbenchLinks(kind, 'agent', 'case', 'line')).toMatchObject({
        workbench: { viewKey, parameters: { productLineId: 'line', tab: 'features' } },
        historyWorkbench: { viewKey, parameters: { productLineId: 'line', tab: 'history' } }
      })
    }
  })
  it('adds document templates while retaining historical notice versions', () => {
    const registry = new FlowTemplateRegistry()
    expect(registry.require('technical_notice_bom_change').version).toBe(7)
    expect(registry.require('technical_notice_bom_change', 3).version).toBe(3)
    expect(registry.require('technical_notice_bom_change', 4).version).toBe(4)
    expect(registry.require('full_lifecycle').version).toBe(4)
    expect(registry.require('sales_inquiry').version).toBe(1)
    expect(registry.require('technical_notice_bom_change', 5).version).toBe(5)
    expect(registry.require('contract_document_to_bom', 1).version).toBe(1)
    expect(registry.require('sales_order_to_bom', 1).version).toBe(1)
  })

  for (const blueprint of DOCUMENT_BOM_BLUEPRINTS) describe(`${blueprint.templateKey}@${blueprint.version}`, () => {
    it('preserves both deterministic branches and product-scoped downstream stages', () => {
      expect(() => validateDocumentBomBlueprint(blueprint)).not.toThrow()
      expect(blueprint.tasks.slice(2).every((task) => task.scope === 'product_line')).toBe(true)
      expect(blueprint.edges).toEqual(expect.arrayContaining([
        { from: 'product-change-router', to: 'product-complete', condition: 'reuse_approved' },
        { from: 'product-material-router', to: 'product-bom-lock', condition: 'new_material_not_required' }
      ]))
      expect(() => validateDocumentBomBlueprint({ ...blueprint, edges: [...blueprint.edges, { from: 'case-complete', to: 'document-intake' }] })).toThrow('cycle')
    })
    it.each(blueprint.tasks)('opens $nodeKey in the correct View, product and Tab, including repeated opens', (task) => {
      const snapshot = createDocumentBomPreview(blueprint.kind)
      const target = studioNavigation(blueprint, { caseId: snapshot.case.id, productLineId: 'product-004', nodeKey: task.nodeKey, tab: 'sources' })
      expect(target.viewKey).toBe(documentStudioViewKey(blueprint.kind))
      expect(target.parameters).toMatchObject({ productLineId: 'product-004', nodeKey: task.nodeKey, tab: task.tab })
      const reloaded = resolveStudioLocation(snapshot, { caseId: target.selectionId, ...target.parameters })
      expect(reloaded).toMatchObject({ productLineId: 'product-004', tab: task.tab })
      expect(studioNavigation(blueprint, reloaded)).toEqual(target)
    })
    it('keeps fixtures isolated, records reuse without a new BOM, and blocks only one product', () => {
      const snapshot = createDocumentBomPreview(blueprint.kind)
      expect(snapshot.actions.every((action) => !action.available)).toBe(true)
      expect(new Set(snapshot.products.map((item) => item.masterDataContextId)).size).toBe(4)
      expect(snapshot.products.find((item) => item.outcome === 'reused')).toMatchObject({ technicalBomId: null, operations: [], blockers: [] })
      const blocked = snapshot.products.find((item) => item.outcome === 'blocked')!
      expect(blocked.candidates).toEqual([])
      expect(blocked.features.find((feature) => feature.status === 'missing')?.evidence.excerpt.en_US).toContain('voltage is missing')
      expect(resolveStudioLocation(snapshot, { caseId: snapshot.case.id, nodeKey: 'product-change-review' }).productLineId).toBe('product-001')
      expect(() => resolveStudioLocation(snapshot, { caseId: 'foreign-case' })).toThrow('preview_case_not_found')
      expect(() => resolveStudioLocation(snapshot, { caseId: snapshot.case.id, productLineId: 'foreign-product' })).toThrow('studio_product_not_found')
      expect(() => resolveStudioLocation(snapshot, { caseId: snapshot.case.id, nodeKey: 'unknown' })).toThrow('studio_node_not_found')
      snapshot.products[0].features[0].value = 'changed'
      expect(snapshot.products[1].features[0].value).toBe('150')
      expect(createDocumentBomPreview(blueprint.kind).products[0].features[0].value).toBe('150')
    })
  })

  it('requires an explicit product, revision, node and idempotency scope for product-scoped writes', () => {
    const input = { caseId: '11111111-1111-4111-8111-111111111111', productLineId: '22222222-2222-4222-8222-222222222222', nodeKey: 'product-features', expectedRevision: 1, idempotencyKey: 'operation-001' }
    expect(productMutationSchema.safeParse(input).success).toBe(true)
    expect(productMutationSchema.safeParse({ ...input, productLineId: undefined }).success).toBe(false)
    expect(productMutationSchema.safeParse({ ...input, caseId: 'preview-contract-001' }).success).toBe(false)
    expect(documentBomSourceTypeSchema.parse('sales_order')).toBe('sales_order')
  })

  it('declares one owner per registered tool and never gives Agents a lock or manual candidate selection tool', () => {
    const names = DOCUMENT_BOM_ENGINEERING_TOOLS.map((tool) => tool.name)
    expect(new Set(names).size).toBe(names.length)
    const known = new Set<string>(DOCUMENT_AGENT_TOOL_NAMES)
    const allowed = Object.values(DOCUMENT_BOM_NODE_TOOLS).flat()
    expect(allowed.every((name) => known.has(name))).toBe(true)
    expect(allowed).not.toContain('bom_lifecycle_lock_technical_bom')
    expect(allowed).not.toContain('bom_lifecycle_select_pbom_candidate')
    expect(DOCUMENT_BOM_BLUEPRINTS.every((blueprint) => blueprint.tasks.every((task) => task.nodeKey in DOCUMENT_BOM_NODE_TOOLS))).toBe(true)
  })
})

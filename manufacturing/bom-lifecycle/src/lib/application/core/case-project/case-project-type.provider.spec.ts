jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  ProjectTypeProvider: () => () => undefined
}))
import { DataSource } from 'typeorm'
import type { ProjectTypeContext, ProjectTypePipelineNode } from '@xpert-ai/plugin-sdk'
import { CaseProjectTypeProvider } from './case-project-type.provider'
import { LifecycleCaseEntity } from '../../../infrastructure/entities'
import { LifecycleCaseProductEntity } from '../../../document-bom/runtime/document-bom.entities'
import { BOM_CASE_PROJECT_TYPE } from '../../../project-type'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'

const context: ProjectTypeContext = {
  ...BOM_CASE_PROJECT_TYPE,
  tenantId: 'tenant',
  organizationId: 'org',
  userId: 'creator',
  xpertId: 'assistant',
  purpose: 'provision'
}
function fixture() {
  const repository = new DataSource({ type: 'postgres', driver: {} }).getRepository(LifecycleCaseEntity)
  const entity = Object.assign(new LifecycleCaseEntity(), {
    id: 'case',
    caseNo: 'AUTO-001',
    title: '汽车电动机',
    flowTemplateKey: 'contract_document_to_bom',
    flowTemplateVersion: 1,
    createdById: 'creator',
    projectProvisioningXpertId: 'assistant'
  })
  const lookup = jest.spyOn(repository, 'findOneBy').mockResolvedValue(entity)
  return { provider: new CaseProjectTypeProvider(repository, new FlowTemplateRegistry()), lookup, entity, repository }
}
it('resolves the persisted Case to its full public workbench key in organization scope', async () => {
  const f = fixture()
  await expect(f.provider.resolve(context, 'project')).resolves.toMatchObject({
    viewKey: 'bom_lifecycle_document_bom_studio_provider__bom_lifecycle_contract_bom_studio',
    selectionId: 'case',
    xpertId: 'assistant'
  })
  expect(f.lookup).toHaveBeenCalledWith(
    expect.objectContaining({ tenantId: 'tenant', organizationId: 'org', workspaceProjectId: 'project' })
  )
})
it('rejects missing links and a different provisioning actor', async () => {
  const f = fixture()
  await expect(f.provider.resolve({ ...context, userId: 'other' }, 'project')).rejects.toMatchObject({
    code: 'case_project_creator_required'
  })
  f.lookup.mockResolvedValue(null)
  await expect(f.provider.resolve(context, 'project')).rejects.toMatchObject({ code: 'case_project_missing' })
})
it('opens the governed Case creation workflow', async () => {
  await expect(fixture().provider.createEntry(context)).resolves.toEqual({
    parameters: { createScenario: true },
    viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench'
  })
})

const focus: ProjectTypePipelineNode = { instanceId: 'instance', ownerRef: 'bom_lifecycle.pipeline@1', sourceKey: 'case',
  node: { key: 'expanded', nodeKey: 'product-bom-lock', expansionKey: 'product', title: '汽车电动机',
    kind: 'human_gate', laneKey: 'engineering', stageKey: 'validate', taskKeys: [], evidence: [],
    navigation: { kind: 'project_application' },
    state: { lifecycle: 'completed', runtime: 'succeeded', readiness: 'waiting', applicability: 'selected', freshness: 'current' } }
}
it('resolves the exact product and blueprint tab without changing the governed Assistant', async () => {
  const f = fixture()
  const read = jest.spyOn(f.repository.manager, 'findOneBy').mockResolvedValue(Object.assign(new LifecycleCaseProductEntity(), { id: 'product', caseId: 'case' }))
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', focus)).resolves.toEqual({
    viewKey: 'bom_lifecycle_document_bom_studio_provider__bom_lifecycle_contract_bom_studio', selectionId: 'case',
    parameters: { nodeKey: 'product-bom-lock', productLineId: 'product', tab: 'validation' }
  })
  expect(read).toHaveBeenCalledWith(LifecycleCaseProductEntity, expect.objectContaining({ id: 'product', caseId: 'case', tenantId: 'tenant', organizationId: 'org' }))
  read.mockResolvedValue(null)
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', focus)).rejects.toMatchObject({ code: 'case_node_entry_unavailable' })
})
it.each([
  { ...focus, ownerRef: 'foreign.pipeline@1' }, { ...focus, sourceKey: 'foreign-case' },
  { ...focus, node: { ...focus.node, nodeKey: 'foreign-node' } },
  { ...focus, node: { ...focus.node, nodeKey: 'document-products', expansionKey: 'foreign-case' } }
])('rejects unsupported or foreign domain focus', async target => {
  await expect(fixture().provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', target)).rejects.toMatchObject({ code: 'case_node_entry_unavailable' })
})
it.each([6, 7])('opens historical notice v%i in the Case workbench and checks its product scope', async version => {
  const f = fixture()
  f.entity.flowTemplateKey = 'technical_notice_bom_change'
  f.entity.flowTemplateVersion = version
  const read = jest.spyOn(f.repository.manager, 'findOneBy').mockResolvedValue(Object.assign(new LifecycleCaseProductEntity(), { id: 'product', caseId: 'case' }))
  const open = { ...context, purpose: 'open' as const }
  const expected = { viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench', selectionId: 'case' }
  await expect(f.provider.resolve(open, 'project')).resolves.toMatchObject(expected)
  await expect(f.provider.resolveNodeEntry(open, 'project', focus)).resolves.toMatchObject(expected)
  expect(read).toHaveBeenCalledWith(LifecycleCaseProductEntity, expect.objectContaining({ id: 'product', caseId: 'case', tenantId: 'tenant', organizationId: 'org' }))
  read.mockResolvedValue(null)
  await expect(f.provider.resolveNodeEntry(open, 'project', focus)).rejects.toMatchObject({ code: 'case_node_entry_unavailable' })
})
it('selects Case-scoped source tabs without inventing a product identity', async () => {
  await expect(fixture().provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', {
    ...focus, node: { ...focus.node, nodeKey: 'document-intake', expansionKey: 'case' }
  })).resolves.toMatchObject({ parameters: { nodeKey: 'document-intake', tab: 'sources' } })
})
it.each([
  ['full_lifecycle', 4, 'requirement-baseline'],
  ['technical_notice_bom_change', 3, 'technical-notice-baseline'],
  ['technical_notice_bom_change', 5, 'technical-notice-bom-review']
] as const)('opens the exact node in its frozen %s@%s Case workspace', async (templateKey, version, nodeKey) => {
  const f = fixture(); f.entity.flowTemplateKey = templateKey; f.entity.flowTemplateVersion = version
  await expect(f.provider.resolve({ ...context, purpose: 'open' }, 'project')).resolves.toMatchObject({
    viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench'
  })
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', {
    ...focus, node: { ...focus.node, key: nodeKey, nodeKey, expansionKey: 'case' }
  })).resolves.toEqual({ viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench', selectionId: 'case',
    parameters: { selectedNodeId: nodeKey } })
})
it.each([
  { nodeKey: 'technical-notice-baseline', key: 'technical-notice-baseline', expansionKey: 'case' },
  { nodeKey: 'requirement-baseline', key: 'requirement-baseline', expansionKey: 'foreign-case' },
  { nodeKey: 'requirement-baseline', key: 'foreign-key', expansionKey: 'case' },
  { nodeKey: 'new-material-router', key: 'new-material-router', expansionKey: 'case' }
])('does not interpret foreign or unsupported Case nodes as workspaces: %j', async node => {
  const f = fixture(); f.entity.flowTemplateKey = 'full_lifecycle'; f.entity.flowTemplateVersion = 4
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', { ...focus, node: { ...focus.node, ...node } }))
    .rejects.toMatchObject({ code: 'case_node_entry_unavailable' })
})

it('returns the exact host-validated focus through the independent business entry', async () => {
  const f = fixture(); f.entity.flowTemplateKey = 'full_lifecycle'; f.entity.flowTemplateVersion = 4
  const returnFocus = { instanceId: 'instance', roundId: 'round', nodeId: 'node' }
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', { ...focus, returnFocus,
    node: { ...focus.node, key: 'requirement-baseline', nodeKey: 'requirement-baseline', expansionKey: 'case' } })).resolves.toMatchObject({
      viewKey: 'bom_lifecycle_node_workbench_provider__bom_lifecycle_node_workbench',
      parameters: { selectedNodeId: 'requirement-baseline', pipelineProjectId: 'project', pipelineCaseId: 'case', pipelineInstanceId: 'instance', pipelineRoundId: 'round', pipelineNodeId: 'node' }
    })
  await expect(f.provider.createEntry(context)).resolves.toMatchObject({ parameters: { createScenario: true } })
})

it.each(['product-complete', 'product-change-router', 'product-material-router'])('opens product history for %s and rejects foreign products', async nodeKey => {
  const f = fixture()
  const read = jest.spyOn(f.repository.manager, 'findOneBy').mockResolvedValue(Object.assign(new LifecycleCaseProductEntity(), { id: 'product', caseId: 'case' }))
  const target = { ...focus, node: { ...focus.node, nodeKey } }
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', target)).resolves.toMatchObject({ parameters: { productLineId: 'product', tab: 'history' } })
  read.mockResolvedValue(null)
  await expect(f.provider.resolveNodeEntry({ ...context, purpose: 'open' }, 'project', target)).rejects.toMatchObject({ code: 'case_node_entry_unavailable' })
})

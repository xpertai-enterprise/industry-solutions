jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { BOM_LIFECYCLE_AGENT_KEYS } from '../../assistant/assistant-role.constants'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { FlowAccessPolicyService } from './flow-access-policy.service'
import { FlowCaseProjectionService } from './flow-case-projection.service'

describe('FlowAccessPolicyService', () => {
  const policy = new FlowAccessPolicyService()
  const flow = new FlowCaseProjectionService(new FlowTemplateRegistry()).project(overview())
  const allFeatures = [...new Set(flow.executionProfiles.flatMap((profile) => [...profile.featureKeys]))]
  const externalAssistants = flow.executionProfiles.flatMap((profile) => profile.agentKey && profile.standaloneAssistantTemplateKey
    ? [{
        title: profile.executionProfileKey === 'commercial_engineering' ? '询报价工程助手（组织实例）' : profile.standaloneAssistantTitle,
        name: profile.standaloneAssistantTemplateKey,
        status: 'available' as const,
        primaryAgentKey: profile.agentKey,
        publishedVersion: '2',
        templateSource: {
          templateId: `@xpert-ai/plugin-bom-lifecycle:${profile.standaloneAssistantTemplateKey}`,
          templateKey: profile.standaloneAssistantTemplateKey,
          pluginName: '@xpert-ai/plugin-bom-lifecycle'
        }
      }]
    : [])

  it.each([
    [BOM_LIFECYCLE_AGENT_KEYS.inquiry, 'source-package', 'technical-inquiry'],
    [BOM_LIFECYCLE_AGENT_KEYS.bom, 'master-data-context', 'bom-engineering'],
    [BOM_LIFECYCLE_AGENT_KEYS.commercial, 'quotation', 'commercial'],
    [BOM_LIFECYCLE_AGENT_KEYS.fulfillment, 'contract', 'contract-fulfillment']
  ])('grants %s only its owned business lane', (agentKey, managedNodeKey, managedLaneKey) => {
    const projected = policy.apply(flow, { activeAgentKey: agentKey, availableFeatureKeys: allFeatures })
    expect(projected.nodes.find((node) => node.nodeKey === managedNodeKey)).toMatchObject({
      accessLevel: 'manage', canOpenDetails: true, runtimeBinding: 'current_primary'
    })
    expect(projected.lanes.find((lane) => lane.laneKey === managedLaneKey)).toMatchObject({ accessLevel: 'manage' })
    expect(projected.nodes.filter((node) => node.executionMode !== 'system' && node.executorAgentKey !== agentKey))
      .toEqual(expect.arrayContaining([expect.objectContaining({
        accessLevel: 'overview_only', canOpenDetails: false, canOpenWorkspace: false, canExecute: false,
        allowedActions: [], blockingReasons: []
      })]))
  })

  it('projects the current Xpert title onto its owned lane', () => {
    const projected = policy.apply(flow, {
      activeAgentKey: BOM_LIFECYCLE_AGENT_KEYS.bom,
      assistantTitle: 'BOM 工程助手 人形机器人电驱验收',
      availableFeatureKeys: allFeatures
    })
    expect(projected.lanes.find((lane) => lane.laneKey === 'bom-engineering')?.assistantTitle)
      .toBe('BOM 工程助手 人形机器人电驱验收')
    expect(projected.lanes.find((lane) => lane.laneKey === 'technical-inquiry')?.assistantTitle)
      .toBe('技术征询工程助手')
  })

  it('lets the Orchestrator manage every business lane while keeping system nodes read-only', () => {
    const projected = policy.apply(flow, {
      activeAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator,
      availableFeatureKeys: allFeatures,
      availableAssistants: externalAssistants
    })
    expect(projected.nodes.filter((node) => node.executionMode !== 'system').every((node) => node.accessLevel === 'manage')).toBe(true)
    expect(projected.nodes.filter((node) => node.executionMode !== 'system').every((node) => node.runtimeBinding === 'external_assistant')).toBe(true)
    expect(projected.nodes.find((node) => node.nodeKey === 'new-material-router')).toMatchObject({
      accessLevel: 'system_readonly', canExecute: false, runtimeBinding: 'system'
    })
    expect(projected.lanes.find((lane) => lane.laneKey === 'commercial')).toMatchObject({
      assistantTitle: '询报价工程助手（组织实例）',
      assistantPublishedVersion: '2',
      runtimeBinding: 'external_assistant'
    })
  })

  it.each([
    ['missing', [], 'assistant_binding_missing'],
    ['ambiguous', [...externalAssistants, externalAssistants.find((assistant) => assistant.primaryAgentKey === BOM_LIFECYCLE_AGENT_KEYS.bom)!], 'assistant_binding_ambiguous'],
    ['unpublished', externalAssistants.map((assistant) => assistant.primaryAgentKey === BOM_LIFECYCLE_AGENT_KEYS.bom ? { ...assistant, status: 'unpublished' as const } : assistant), 'assistant_unpublished'],
    ['incompatible', externalAssistants.map((assistant) => assistant.primaryAgentKey === BOM_LIFECYCLE_AGENT_KEYS.bom ? { ...assistant, templateSource: { ...assistant.templateSource, pluginName: '@example/incompatible' } } : assistant), 'assistant_binding_incompatible']
  ])('projects %s external Assistant binding as unavailable', (_name, availableAssistants, reason) => {
    const projected = policy.apply(flow, {
      activeAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator,
      availableFeatureKeys: allFeatures,
      availableAssistants
    })
    expect(projected.nodes.find((node) => node.nodeKey === 'technical-bom-draft')).toMatchObject({
      accessLevel: 'manage', runtimeBinding: 'unavailable', canExecute: false, executionUnavailableReason: reason
    })
  })

  it.each([BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence, 'Agent_Unknown', undefined])(
    'limits %s to a scrubbed overview',
    (agentKey) => {
      const projected = policy.apply(flow, { activeAgentKey: agentKey, availableFeatureKeys: allFeatures })
      const businessNodes = projected.nodes.filter((node) => node.executionMode !== 'system')
      expect(businessNodes.every((node) => node.accessLevel === 'overview_only')).toBe(true)
      expect(businessNodes.every((node) => !node.canOpenDetails && !node.workspaceKey && node.allowedActions.length === 0)).toBe(true)
      expect(projected.executableNodes).toEqual([])
    }
  )

  it('requires both lane ownership and every declared Feature', () => {
    const projected = policy.apply(flow, {
      activeAgentKey: BOM_LIFECYCLE_AGENT_KEYS.bom,
      availableFeatureKeys: []
    })
    expect(projected.nodes.find((node) => node.nodeKey === 'technical-bom-draft')).toMatchObject({
      accessLevel: 'overview_only', accessReason: 'missing_feature', requiredFeatureKeys: []
    })
  })
})

function overview() {
  return {
    id: 'case-001', caseNo: 'AUTO-CASE-001', caseType: 'bom' as const, stage: 'bom_engineering' as const, revision: 8,
    flowTemplateKey: 'full_lifecycle', flowTemplateVersion: 3, flowRouteRevision: 0, flowDecisions: {}, blockers: [],
    counts: { sourceCount: 1, technicalNoticeSourceCount: 0, requirementCount: 1, bomLineCount: 0, openMaterialRequestCount: 0, totalMaterialRequestCount: 0 },
    references: {}, baseline: null, masterDataContext: null, configurationProjection: null,
    artifacts: { technicalBom: null, quotation: null, contract: null, production: null, notice: null }
  }
}

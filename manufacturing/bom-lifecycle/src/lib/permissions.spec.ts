jest.mock('axios', () => ({ default: {}, create: () => ({}) }), { virtual: true })

import type { RuntimePermission } from '@xpert-ai/plugin-sdk'
import { bomLifecyclePermissions } from './permissions'

const PLATFORM_CAPABILITY_PATTERN = /^platform(?:\.[\w-]+)+$/
const OPERATION_PATTERN = /^[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)?$/

describe('bomLifecyclePermissions', () => {
  it('declares baidu-ocr integration read and all 16 verified SDK platform runtime capabilities', () => {
    const sdk = jest.requireActual('@xpert-ai/plugin-sdk') as Record<string, { id?: string } | undefined>
    const integration = bomLifecyclePermissions.filter((entry) => entry.type === 'integration')
    const runtime = bomLifecyclePermissions.filter((entry): entry is RuntimePermission => entry.type === 'runtime')

    expect(integration).toEqual([{ type: 'integration', service: 'baidu-ocr', operations: ['read'] }])
    expect(runtime).toHaveLength(16)

    const expectedPairs: Array<[string, string]> = [
      ['ProjectAccessRuntimeCapability', 'platform.project.access'],
      ['ProjectProvisioningRuntimeCapability', 'platform.project.provisioning'],
      ['ProjectPipelinesRuntimeCapability', 'platform.project.pipelines'],
      ['ProjectPipelineCatalogRuntimeCapability', 'platform.project.pipeline_catalog'],
      ['ProjectPipelineCommandsRuntimeCapability', 'platform.project.pipeline_commands'],
      ['ProjectPipelineEvidenceRuntimeCapability', 'platform.project.pipeline_evidence'],
      ['ProjectPipelineProviderActionsRuntimeCapability', 'platform.project.pipeline_provider_actions'],
      ['AssistantTaskRuntimeCapability', 'platform.assistant_task'],
      ['WorkspaceFilesRuntimeCapability', 'platform.workspace.files'],
      ['KnowledgebaseRuntimeCapability', 'platform.knowledgebase'],
      ['KnowledgebaseDocumentsRuntimeCapability', 'platform.knowledgebase.documents'],
      ['KnowledgebaseProvisioningRuntimeCapability', 'platform.knowledgebase.provisioning'],
      ['KnowledgeGraphRuntimeCapability', 'platform.knowledge-graph'],
      ['EvolutionRuntimeCapability', 'platform.agent-evolution'],
      ['EvolutionBaselineRuntimeCapability', 'platform.agent-evolution.baselines'],
      ['EvolutionChangeRuntimeCapability', 'platform.agent-evolution.changes'],
    ]

    for (const [symbol, expectedId] of expectedPairs) {
      expect(sdk[symbol]?.id).toBe(expectedId)
    }

    expect(runtime.map((entry) => entry.capability)).toEqual(expectedPairs.map(([, id]) => id))
    expect(runtime.map((entry) => entry.capability)).not.toContain('xpert.app-role')
  })

  it('contains no duplicate capabilities or operations and follows platform naming rules', () => {
    const runtime = bomLifecyclePermissions.filter((entry): entry is RuntimePermission => entry.type === 'runtime')
    const capabilityIds = runtime.map((entry) => entry.capability)

    expect(new Set(capabilityIds).size).toBe(capabilityIds.length)
    for (const entry of runtime) {
      expect(entry.capability).toMatch(PLATFORM_CAPABILITY_PATTERN)
      expect(entry.operations.length).toBeGreaterThan(0)
      expect(new Set(entry.operations).size).toBe(entry.operations.length)
      for (const op of entry.operations) {
        expect(op).toMatch(OPERATION_PATTERN)
      }
    }
  })
})

import {
  AssistantTaskRuntimeCapability,
  EvolutionBaselineRuntimeCapability,
  EvolutionChangeRuntimeCapability,
  EvolutionRuntimeCapability,
  KnowledgebaseDocumentsRuntimeCapability,
  KnowledgebaseProvisioningRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  KnowledgeGraphRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelineEvidenceRuntimeCapability,
  ProjectPipelineProviderActionsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectProvisioningRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type Permissions,
} from '@xpert-ai/plugin-sdk'

/**
 * Runtime permission ceiling for `@xpert-ai/plugin-bom-lifecycle`.
 * Optional chaining preserves compatibility with unit tests that mock a minimal
 * `@xpert-ai/plugin-sdk` surface while matching the verified SDK 3.44.4 IDs.
 * Provider-local `xpert.app-role` is intentionally excluded.
 */
export const bomLifecyclePermissions: Permissions = [
  { type: 'integration', service: 'baidu-ocr', operations: ['read'] },
  {
    type: 'runtime',
    capability: ProjectAccessRuntimeCapability?.id ?? 'platform.project.access',
    operations: ['listReadable', 'assertManage', 'assertEdit', 'assertAssistant'],
  },
  {
    type: 'runtime',
    capability: ProjectProvisioningRuntimeCapability?.id ?? 'platform.project.provisioning',
    operations: ['ensure'],
  },
  {
    type: 'runtime',
    capability: ProjectPipelinesRuntimeCapability?.id ?? 'platform.project.pipelines',
    operations: ['list', 'graph', 'rounds', 'refresh', 'synchronize'],
  },
  {
    type: 'runtime',
    capability: ProjectPipelineCatalogRuntimeCapability?.id ?? 'platform.project.pipeline_catalog',
    operations: ['list'],
  },
  {
    type: 'runtime',
    capability: ProjectPipelineCommandsRuntimeCapability?.id ?? 'platform.project.pipeline_commands',
    operations: ['configure', 'start', 'decide', 'nextRound', 'cancel', 'retry'],
  },
  {
    type: 'runtime',
    capability: ProjectPipelineEvidenceRuntimeCapability?.id ?? 'platform.project.pipeline_evidence',
    operations: ['read'],
  },
  {
    type: 'runtime',
    capability: ProjectPipelineProviderActionsRuntimeCapability?.id ?? 'platform.project.pipeline_provider_actions',
    operations: ['list', 'submit'],
  },
  {
    type: 'runtime',
    capability: AssistantTaskRuntimeCapability?.id ?? 'platform.assistant_task',
    operations: [
      'resolvePublishedAgent',
      'getPublishedContext',
      'getTaskStatus',
      'assertExternalAssistantBinding',
      'listExternalAssistantBindings',
      'listCorrelatedExecutions',
      'cancelTask',
      'preparePipelineTask',
      'startTask',
    ],
  },
  {
    type: 'runtime',
    capability: WorkspaceFilesRuntimeCapability?.id ?? 'platform.workspace.files',
    operations: [
      'appData',
      'uploadBuffer',
      'understandFile',
      'getUnderstandingStatus',
      'validateUnderstandingReferences',
      'listUnderstandingChunks',
      'searchUnderstandingChunks',
      'resolveRuntimeReference',
      'readRuntimeBuffer',
      'writeRuntimeBuffer',
      'readBuffer',
      'resolveFile',
      'deleteFile',
    ],
  },
  {
    type: 'runtime',
    capability: KnowledgebaseRuntimeCapability?.id ?? 'platform.knowledgebase',
    operations: ['query', 'get', 'getAccess', 'list', 'search', 'writeChunk', 'deleteChunks'],
  },
  {
    type: 'runtime',
    capability: KnowledgebaseDocumentsRuntimeCapability?.id ?? 'platform.knowledgebase.documents',
    operations: [
      'getProcessingOptions',
      'uploadFile',
      'listDocuments',
      'createFolder',
      'moveDocument',
      'importArchive',
      'createDocuments',
      'startProcessing',
      'getDocumentStatus',
      'deleteDocuments',
      'readText',
      'readSource',
      'readImage',
    ],
  },
  {
    type: 'runtime',
    capability: KnowledgebaseProvisioningRuntimeCapability?.id ?? 'platform.knowledgebase.provisioning',
    operations: ['ensure', 'connectAgent'],
  },
  {
    type: 'runtime',
    capability: KnowledgeGraphRuntimeCapability?.id ?? 'platform.knowledge-graph',
    operations: ['queryEntities', 'readNeighborhood', 'publish', 'status'],
  },
  {
    type: 'runtime',
    capability: EvolutionRuntimeCapability?.id ?? 'platform.agent-evolution',
    operations: ['resolveExecutionPlan', 'getCapabilityBundle', 'getCapabilityVersion'],
  },
  {
    type: 'runtime',
    capability: EvolutionBaselineRuntimeCapability?.id ?? 'platform.agent-evolution.baselines',
    operations: ['inspect', 'publish'],
  },
  {
    type: 'runtime',
    capability: EvolutionChangeRuntimeCapability?.id ?? 'platform.agent-evolution.changes',
    operations: ['prepare', 'get', 'list', 'decide', 'publish'],
  },
]

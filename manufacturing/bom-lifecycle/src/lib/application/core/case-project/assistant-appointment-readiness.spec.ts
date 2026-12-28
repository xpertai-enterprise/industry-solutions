jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`,
  AssistantTaskRuntimeCapability: { id: 'platform.assistant_task' },
  ProjectAccessRuntimeCapability: { id: 'platform.project.access' },
  ProjectPipelinesRuntimeCapability: { id: 'platform.project.pipelines' },
  ProjectPipelineCatalogRuntimeCapability: { id: 'platform.project.pipeline_catalog' },
  ProjectPipelineProviderActionsRuntimeCapability: { id: 'platform.project.pipeline_provider_actions' },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('XPERT_RUNTIME_CAPABILITIES_TOKEN'),
}))
jest.mock('../../../document-bom/runtime/document-query.service', () => ({ DocumentQueryService: class {} }))
jest.mock('../../../document-bom/runtime/document-source.service', () => ({ DocumentSourceService: class {} }))
jest.mock('../../../integration/project-pipeline/bom-pipeline-execution', () => ({
  savePipelineExecution: jest.fn(async (repo: { save: (v: unknown) => Promise<unknown> }, entity: unknown) => repo.save(entity)),
}))

import {
  AssistantTaskRuntimeCapability,
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineProviderActionsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  type RuntimeCapabilityRegistry,
} from '@xpert-ai/plugin-sdk'
import { DataSource } from 'typeorm'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../../constants'
import { BOM_SOP_CONTRIBUTION_KEY } from '../../../sop-pipeline/definition'
import { DocumentExecutionService } from '../../../document-bom/runtime/document-execution.service'
import { DocumentBomStore, DOCUMENT_BOM_INTAKE_FEATURE } from '../../../document-bom/runtime/document-bom.store'
import { DocumentBomCaseEntity } from '../../../document-bom/runtime/document-bom.entities'
import type { DocumentActor } from '../../../document-bom/runtime/contracts'
import type { DocumentQueryService } from '../../../document-bom/runtime/document-query.service'
import type { DocumentSourceService } from '../../../document-bom/runtime/document-source.service'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../../infrastructure/entities'
import { CaseAgentDispatchService } from './case-agent-dispatch.service'

const CASE_ID = '10000000-0000-4000-8000-000000000010'
const PROJECT_ID = '20000000-0000-4000-8000-000000000020'
const ORCHESTRATOR_ID = '30000000-0000-4000-8000-000000000030'
const INQUIRY_ID = '40000000-0000-4000-8000-000000000040'

function buildRegistry(options: {
  catalogAvailable?: boolean
  canManage?: boolean
  assistants?: Array<{ id: string; roleKey: string; appointmentId?: string }>
  bindings?: Array<Record<string, unknown>>
}) {
  const listExternalAssistantBindings = jest.fn(async () => options.bindings ?? [{
    title: '技术征询工程助手',
    name: '技术征询工程助手',
    status: 'available',
    primaryAgentKey: 'Agent_InquiryEngineer',
    publishedVersion: '1',
    templateSource: {
      templateId: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle-inquiry-engineer`,
      pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
      templateKey: 'bom-lifecycle-inquiry-engineer',
    },
  }])
  const getPublishedContext = jest.fn(async (id: string) => (
    id === INQUIRY_ID
      ? {
          primaryAgentKey: 'Agent_InquiryEngineer',
          publishedVersion: '1',
          features: [],
          availableAgents: [],
          templateSource: {
            templateId: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle-inquiry-engineer`,
            pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
            templateKey: 'bom-lifecycle-inquiry-engineer',
          },
        }
      : {
          primaryAgentKey: 'Agent_LifecycleOrchestrator',
          publishedVersion: '1',
          features: [],
          availableAgents: [],
          templateSource: {
            templateId: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle-orchestrator`,
            pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
            templateKey: 'bom-lifecycle-orchestrator',
          },
        }
  ))
  const startTask = jest.fn(async () => ({ status: 'running' as const }))
  const listReadable = jest.fn(async () => [{
    projectId: PROJECT_ID,
    canManage: options.canManage ?? true,
    archived: false,
    role: 'owner',
    assistantIds: [ORCHESTRATOR_ID, INQUIRY_ID],
  }])
  const catalogList = jest.fn(async () => ({
    canManage: options.canManage ?? true,
    items: [{ contributionKey: BOM_SOP_CONTRIBUTION_KEY, assistants: options.assistants ?? [] }],
  }))
  const pipelineGraph = jest.fn(async () => ({
    historical: false,
    roundId: 'round-1',
    round: { state: 'active' },
    instance: { sourceKey: CASE_ID, ownerRef: 'bom_lifecycle.pipeline@1' },
    nodes: [{ id: 'node-1', projection: { nodeKey: 'document-products', kind: 'work', expansionKey: CASE_ID } }],
  }))
  const providerActionsList = jest.fn(async () => ({
    dispatchEnabled: true,
    target: { instanceId: 'inst-1', roundId: 'round-1', nodeInstanceId: 'node-1' },
    items: [{ ref: 'bom_lifecycle.run_node@1', sourceRevision: 'rev-1', parameters: [], defaults: {} }],
  }))
  const providerActionsSubmit = jest.fn(async () => ({ id: 'op-1', state: 'queued' }))

  const map = new Map<unknown, unknown>([
    [AssistantTaskRuntimeCapability, { listExternalAssistantBindings, getPublishedContext, startTask }],
    [ProjectAccessRuntimeCapability, { listReadable }],
    [ProjectPipelinesRuntimeCapability, { graph: pipelineGraph }],
    [ProjectPipelineProviderActionsRuntimeCapability, { list: providerActionsList, submit: providerActionsSubmit }],
  ])
  if (options.catalogAvailable !== false) {
    map.set(ProjectPipelineCatalogRuntimeCapability, { list: catalogList })
  }
  const registry = {
    get: (key: unknown) => map.get(key),
    require: (key: unknown) => {
      if (!map.has(key)) throw new Error(`Missing capability ${String(key)}`)
      return map.get(key)
    },
  } as unknown as RuntimeCapabilityRegistry
  return { registry, listExternalAssistantBindings, startTask, listReadable, catalogList, providerActionsSubmit }
}

const orchestratorActor: DocumentActor = {
  scope: { tenantId: 't-1', organizationId: 'o-1', userId: 'u-1', xpertId: ORCHESTRATOR_ID },
  surface: 'view',
  agentKey: 'Agent_LifecycleOrchestrator',
  features: [DOCUMENT_BOM_INTAKE_FEATURE],
}

describe('Shift-left assistant appointment readiness gate', () => {
  it('blocks DocumentExecutionService.prepareWorkbenchStart before dispatch when inquiry_engineer has no active appointment', async () => {
    const ds = new DataSource({ type: 'postgres', driver: {} })
    const store = new DocumentBomStore(ds)
    jest.spyOn(store, 'requireCase').mockResolvedValue({
      caseEntity: Object.assign(new LifecycleCaseEntity(), {
        id: CASE_ID, caseNo: 'TEST-001', flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2,
      }),
      documentCase: Object.assign(new DocumentBomCaseEntity(), {
        caseId: CASE_ID, kind: 'contract', revision: 1, productsConfirmed: false,
      }),
    })
    const { registry, providerActionsSubmit } = buildRegistry({ assistants: [] })
    const caseProjects = {
      executionProject: jest.fn(async () => PROJECT_ID),
      synchronizePipeline: jest.fn(async () => ({ projectId: PROJECT_ID, links: { instanceId: 'inst-1' } })),
    }
    const service = new DocumentExecutionService(store, {} as DocumentQueryService, {} as DocumentSourceService, registry, caseProjects as never)

    await expect(service.prepareWorkbenchStart(orchestratorActor, {
      caseId: CASE_ID, expectedRevision: 1, operationId: 'op-missing-appt', nodeKey: 'document-products',
    }, 'round-1')).rejects.toMatchObject({
      code: 'assistant_appointment_required',
      message: expect.stringMatching(/岗位任职.*技术征询工程师|技术征询工程师.*岗位任职/),
    })
    expect(providerActionsSubmit).not.toHaveBeenCalled()
  })

  it('allows DocumentExecutionService.prepareWorkbenchStart when inquiry_engineer holds an active appointment', async () => {
    const ds = new DataSource({ type: 'postgres', driver: {} })
    const store = new DocumentBomStore(ds)
    jest.spyOn(store, 'requireCase').mockResolvedValue({
      caseEntity: Object.assign(new LifecycleCaseEntity(), {
        id: CASE_ID, caseNo: 'TEST-001', flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2,
      }),
      documentCase: Object.assign(new DocumentBomCaseEntity(), {
        caseId: CASE_ID, kind: 'contract', revision: 1, productsConfirmed: false,
      }),
    })
    const { registry } = buildRegistry({
      assistants: [{ id: INQUIRY_ID, roleKey: 'inquiry_engineer', appointmentId: 'appt-1' }],
    })
    const caseProjects = {
      executionProject: jest.fn(async () => PROJECT_ID),
      synchronizePipeline: jest.fn(async () => ({ projectId: PROJECT_ID, links: { instanceId: 'inst-1' } })),
    }
    const service = new DocumentExecutionService(store, {} as DocumentQueryService, {} as DocumentSourceService, registry, caseProjects as never)

    const prepared = await service.prepareWorkbenchStart(orchestratorActor, {
      caseId: CASE_ID, expectedRevision: 1, operationId: 'op-ok-appt', nodeKey: 'document-products',
    }, 'round-1')
    expect(prepared.kind).toBe('pipeline')
  })

  it('blocks DocumentExecutionService.start before creating any execution row when inquiry_engineer lacks appointment', async () => {
    const ds = new DataSource({ type: 'postgres', driver: {} })
    const store = new DocumentBomStore(ds)
    const txSpy = jest.spyOn(ds, 'transaction')
    const { registry, startTask } = buildRegistry({ assistants: [] })
    const caseProjects = {
      executionProject: jest.fn(async () => PROJECT_ID),
      synchronizePipeline: jest.fn(async () => ({ projectId: PROJECT_ID, links: { instanceId: 'inst-1' } })),
    }
    const service = new DocumentExecutionService(store, {} as DocumentQueryService, {} as DocumentSourceService, registry, caseProjects as never)

    await expect(service.start(orchestratorActor, {
      caseId: CASE_ID, expectedRevision: 1, operationId: 'op-start-missing', nodeKey: 'document-products',
    })).rejects.toMatchObject({ code: 'assistant_appointment_required' })
    expect(txSpy).not.toHaveBeenCalled()
    expect(startTask).not.toHaveBeenCalled()
  })

  it('skips appointment rejection for non-manager editors or hosts without ProjectPipelineCatalogRuntimeCapability', async () => {
    const ds = new DataSource({ type: 'postgres', driver: {} })
    const store = new DocumentBomStore(ds)
    jest.spyOn(store, 'requireCase').mockResolvedValue({
      caseEntity: Object.assign(new LifecycleCaseEntity(), {
        id: CASE_ID, caseNo: 'TEST-001', flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 2,
      }),
      documentCase: Object.assign(new DocumentBomCaseEntity(), {
        caseId: CASE_ID, kind: 'contract', revision: 1, productsConfirmed: false,
      }),
    })
    const caseProjects = {
      executionProject: jest.fn(async () => PROJECT_ID),
      synchronizePipeline: jest.fn(async () => ({ projectId: PROJECT_ID, links: { instanceId: 'inst-1' } })),
    }

    const editorBuild = buildRegistry({ canManage: false, assistants: [] })
    const editorService = new DocumentExecutionService(store, {} as DocumentQueryService, {} as DocumentSourceService, editorBuild.registry, caseProjects as never)
    await expect(editorService.prepareWorkbenchStart(orchestratorActor, {
      caseId: CASE_ID, expectedRevision: 1, operationId: 'op-editor', nodeKey: 'document-products',
    }, 'round-1')).resolves.toMatchObject({ kind: 'pipeline' })

    const noCatalogBuild = buildRegistry({ catalogAvailable: false, assistants: [] })
    const noCatalogService = new DocumentExecutionService(store, {} as DocumentQueryService, {} as DocumentSourceService, noCatalogBuild.registry, caseProjects as never)
    await expect(noCatalogService.prepareWorkbenchStart(orchestratorActor, {
      caseId: CASE_ID, expectedRevision: 1, operationId: 'op-no-catalog', nodeKey: 'document-products',
    }, 'round-1')).resolves.toMatchObject({ kind: 'pipeline' })
  })

  it('blocks CaseAgentDispatchService.start before reserving an execution when external target role lacks appointment', async () => {
    const ds = new DataSource({ type: 'postgres', driver: {} })
    const txSpy = jest.spyOn(ds, 'transaction')
    const { registry, startTask } = buildRegistry({ assistants: [] })
    const projects = {
      executionProject: jest.fn(async () => PROJECT_ID),
      synchronizePipeline: jest.fn(async () => ({ projectId: PROJECT_ID, links: { instanceId: 'inst-1' } })),
    }
    const dispatch = new CaseAgentDispatchService(ds, projects as never, registry)
    const executionSeed = {
      caseId: CASE_ID,
      workflow: 'flow_node',
      requestId: 'req-missing-appt',
      baselineId: null,
      nodeKey: 'document-products',
      flowTemplateKey: 'contract_document_to_bom',
      flowTemplateVersion: 2,
      executionProfileKey: 'inquiry_engineer',
      flowRouteRevision: 1,
      expectedCaseRevision: 1,
      operationId: 'op-dispatch-missing',
    } as unknown as Pick<
      LifecycleAgentExecutionEntity,
      'caseId' | 'workflow' | 'requestId' | 'baselineId' | 'nodeKey' | 'flowTemplateKey' | 'flowTemplateVersion' | 'executionProfileKey' | 'flowRouteRevision' | 'expectedCaseRevision' | 'operationId'
    >

    await expect(dispatch.start(orchestratorActor.scope, executionSeed, {
      xpertId: ORCHESTRATOR_ID,
      agentKey: 'Agent_LifecycleOrchestrator',
      prompt: 'Run inquiry',
      target: {
        kind: 'external_assistant',
        requesterXpertId: ORCHESTRATOR_ID,
        requesterAgentKey: 'Agent_LifecycleOrchestrator',
        expectation: {
          pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
          templateKey: 'bom-lifecycle-inquiry-engineer',
          agentKey: 'Agent_InquiryEngineer',
        },
      },
    })).rejects.toMatchObject({ code: 'assistant_appointment_required' })
    expect(txSpy).not.toHaveBeenCalled()
    expect(startTask).not.toHaveBeenCalled()
  })
})

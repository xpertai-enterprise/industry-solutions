import { documentPipelineStages } from '../../document-bom/pipeline-blueprint'
import { findDocumentBlueprint } from '../../document-bom/blueprints'
import { projectDocumentStages } from './bom-document-staged-projection'
import { bomNodePresentation } from './bom-pipeline.presentation'
import { expandBomProjection, type BomDocumentProjection } from './bom-pipeline.document'
import { createHash, randomUUID } from 'node:crypto'
import { projectPipelineProjectionSchema, type ProjectPipelineDefinition, type ProjectPipelineProjection,
  type ProjectPipelineNodeState } from '@xpert-ai/contracts'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import type { FlowCaseProjection, FlowNodeProjection } from '../../application/flow/flow-case-projection.service'
import type { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'

import { BOM_PIPELINE_PROVIDER, BOM_PIPELINE_SUBJECT, BOM_PIPELINE_RUN_NODE, BOM_PIPELINE_FEATURE_TASK, documentExecutionOwner } from './constants'
import type { ProjectPipelineProjectionCheckpoint } from '@xpert-ai/plugin-sdk'
import { hasBomNativeDispatchReceipt } from './bom-native-dispatch-receipt'
import { BOM_CASE_PROJECT_TYPE } from '../../project-type'
export const bomPipelineDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Export the source template; never maintain a second BOM node or dependency catalog. */
export function bomPipelineDefinition(registry: FlowTemplateRegistry, flow: Pick<FlowCaseProjection, 'templateKey' | 'templateVersion'>): ProjectPipelineDefinition {
  const template = registry.require(flow.templateKey, flow.templateVersion)
  const staged = !!findDocumentBlueprint(template.templateKey, template.version)?.pipelineLayout
  return {
    key: `bom_lifecycle.${template.templateKey}`, version: `${template.version}.2.0`, title: template.title.zh_Hans,
    projectTypes: [{ ...BOM_CASE_PROJECT_TYPE }],
    executionAuthority: 'provider', providerRef: BOM_PIPELINE_PROVIDER, subjectResolverRef: BOM_PIPELINE_SUBJECT,
    topology: { source: 'provider', presentationAdapterRef: 'bom_lifecycle.flow@1' },
    roles: [...new Set(template.laneBindings.map(lane => lane.accountableRoleKey))].map(key => ({ key, allowedKinds: ['assistant', 'human'] })),
    lanes: template.laneBindings.map((lane, order) => ({ key: lane.laneKey, roleKey: lane.accountableRoleKey,
      label: registry.lane(lane.laneKey).title.zh_Hans, order })),
    stages: staged ? documentPipelineStages : template.nodeKeys.map((key, order) => ({ key, label: registry.node(key).title.zh_Hans, order })),
    presentation: { views: ['tasks', 'pipeline', 'agent_timeline'] }, actionRefs: staged ? [BOM_PIPELINE_RUN_NODE, BOM_PIPELINE_FEATURE_TASK] : [BOM_PIPELINE_RUN_NODE]
  }
}

function runtime(status: LifecycleAgentExecutionEntity['status'] | undefined): ProjectPipelineNodeState['runtime'] {
  return status === 'interrupted' ? 'cancelled' : status ?? 'none'
}
function nodeState(node: FlowNodeProjection, attempts: LifecycleAgentExecutionEntity[]): ProjectPipelineNodeState {
  return {
    lifecycle: node.status === 'completed' ? 'completed' : ['active', 'blocked', 'ready'].includes(node.status) ? 'active' : 'pending',
    readiness: node.status === 'blocked' ? 'blocked' : node.status === 'ready' ? 'ready' : 'waiting',
    applicability: node.status === 'not_applicable' ? 'excluded' : 'selected', freshness: 'current',
    runtime: runtime(attempts[attempts.length - 1]?.status)
  }
}

export function bomPipelineSnapshot(input: {
  caseId: string; title: string; inputDigest: string; definition: ProjectPipelineDefinition; flow: FlowCaseProjection;
  executions: LifecycleAgentExecutionEntity[]; assignments?: ReadonlyMap<string, string>; previous?: ProjectPipelineProjection; document?: BomDocumentProjection
  checkpoint?: ProjectPipelineProjectionCheckpoint | null
  nodeApplicationEntry?: boolean
  nodePresentation?: boolean
}): ProjectPipelineProjection {
  const { previous, flow, checkpoint } = input
  if (checkpoint && (!previous || checkpoint.sourceEpoch !== previous.sourceEpoch)) throw new Error('Pipeline source checkpoint does not match the persisted producer')
  const base = expandBomProjection(flow, input.caseId, input.document)
  const staged = findDocumentBlueprint(flow.templateKey, flow.templateVersion)?.pipelineLayout
  if (staged && !input.document) throw new Error('Missing document Case for staged pipeline')
  const expanded = staged && input.document ? projectDocumentStages(base, input.document) : base
  const completed = staged ? expanded.nodes.some(item => item.node.nodeKey === 'case-complete' && item.node.status === 'completed') : flow.flowStatus === 'completed'
  const previousRunCommitted = !checkpoint || checkpoint.run.key !== previous?.run.key || checkpoint.run.state === 'completed'
  const newRun = !!previous && previousRunCommitted && previous.run.state === 'completed' && (!completed || previous.round.inputDigest !== input.inputDigest)
  const changedInput = !previous || previous.round.inputDigest !== input.inputDigest || newRun
  const sequence = changedInput ? newRun ? 1 : (previous?.round.sequence ?? 0) + 1 : previous!.round.sequence
  const runKey = newRun ? randomUUID() : previous?.run.key ?? randomUUID()
  const roundKey = changedInput ? randomUUID() : previous!.round.key
  // A local snapshot can commit before platform delivery. Always supersede the last accepted round,
  // including when intermediate source revisions were never applied, and preserve lineage on replay.
  const supersedesKey = checkpoint?.run.key === runKey && checkpoint.round.key !== roundKey ? checkpoint.round.key
    : !newRun && changedInput && previous ? previous.round.key : !newRun ? previous?.round.supersedesKey : undefined
  const tasks: ProjectPipelineProjection['tasks'] = []
  const nodes = expanded.nodes.map(source => {
    const { node, key, expansionKey } = source
    const attempts = source.assistantWork === false ? [] : input.executions.filter(item => (staged ? documentExecutionOwner(item.nodeKey ?? '') : item.nodeKey) === node.nodeKey && (item.productLineId ?? undefined) === source.productLineId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
    const state = nodeState(node, attempts)
    if (source.applicability) state.applicability = source.applicability
    if (node.kind === 'task') {
      const old = previous?.tasks.find(task => task.key === key)
      let ordinal = Math.max(0, ...old?.executions.map(attempt => attempt.attempt) ?? [])
      const assignee = source.assistantWork === false ? undefined : input.assignments ? input.assignments.get(node.executionProfileKey) : attempts[attempts.length - 1]?.executorXpertId
      tasks.push({ key, title: node.title.zh_Hans, kind: 'task',
        status: node.status === 'completed' ? 'done' : node.status === 'not_applicable' ? 'cancelled' :
          node.status === 'blocked' ? 'blocked' : node.status === 'active' ? 'in_progress' : 'todo',
        predecessorKeys: [], diagnostic: node.blockingReasons.join('\n').slice(0, 4000),
        ...(assignee ? { assigneeXpertId: assignee } : {}),
        executions: attempts.map(attempt => ({ key: attempt.id,
          attempt: old?.executions.find(item => item.key === attempt.id)?.attempt ?? ++ordinal,
          // Unknown has no terminal business meaning; the node retains the full unknown runtime state.
          status: attempt.status === 'unknown' ? 'queued' : attempt.status === 'interrupted' ? 'cancelled' : attempt.status,
          ...(hasBomNativeDispatchReceipt(attempt) && attempt.executionId ? { agentExecutionId: attempt.executionId } : {}),
          ...(hasBomNativeDispatchReceipt(attempt) && attempt.conversationId ? { conversationId: attempt.conversationId } : {}),
          ...(hasBomNativeDispatchReceipt(attempt) && attempt.threadId ? { threadId: attempt.threadId } : {}),
          ...(attempt.executorXpertId ? { xpertId: attempt.executorXpertId } : {}),
          ...(attempt.agentKey ? { agentKey: attempt.agentKey } : {}),
          // Dispatch/observation timestamps are not actual runtime timestamps.
          ...(attempt.errorMessage ? { error: attempt.errorMessage.slice(0, 4000) } : {})
        }))
      })
    }
    return { key, nodeKey: node.nodeKey, expansionKey, title: node.title.zh_Hans,
      kind: source.pipelineKind ?? (node.kind === 'task' ? node.executionMode === 'human' ? 'human_gate' as const : 'work' as const : node.kind), laneKey: node.laneKey ?? null,
      ...(input.nodePresentation ? { presentation: { ...bomNodePresentation(node, flow), ...(source.decision ? { decision: source.decision } : {}) } } : {}),
      stageKey: source.stageKey ?? node.nodeKey, state, ...(input.nodeApplicationEntry && (node.kind === 'task' || source.historyEntry) ? { navigation: { kind: 'project_application' as const } } : {}), taskKeys: node.kind === 'task' ? [key] : [], evidence: source.evidence }
  })
  const taskKeys = new Set(tasks.map(task => task.key)), nodeKeys = new Set(nodes.map(node => node.key))
  return projectPipelineProjectionSchema.parse({
    schemaVersion: 1, sourceKey: input.caseId, sourceEpoch: previous?.sourceEpoch ?? randomUUID(),
    // An existing Case keeps its exact projection definition. Upgrades require an explicit migration.
    sourceSequence: (previous?.sourceSequence ?? 0) + 1, title: input.title, definition: previous?.definition ?? input.definition,
    subject: { resolverRef: BOM_PIPELINE_SUBJECT, objectKey: input.caseId },
    run: { key: runKey, state: completed ? 'completed' : 'active' },
    round: { key: roundKey, sequence, generation: sequence, state: completed ? 'completed' : 'active', inputDigest: input.inputDigest,
      ...(supersedesKey ? { supersedesKey } : {}),
      subjectVersionSet: [{ resolverRef: BOM_PIPELINE_SUBJECT, objectKey: input.caseId, version: input.inputDigest, digest: input.inputDigest }] },
    nodes, tasks,
    edges: expanded.edges,
    taskTombstones: previous?.tasks.filter(task => !taskKeys.has(task.key)).map(task => ({ key: task.key, reason: 'removed' })) ?? [],
    nodeTombstones: !changedInput ? previous?.nodes.filter(node => !nodeKeys.has(node.key)).map(node => ({ key: node.key, reason: 'removed' })) ?? [] : []
  })
}

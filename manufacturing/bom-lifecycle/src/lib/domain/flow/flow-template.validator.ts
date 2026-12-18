import type {
  FlowLaneDefinition,
  FlowNodeDefinition,
  FlowTemplateDefinition,
  FlowTemplateEdge
} from './flow-template.types'

export function validateFlowCatalog(
  nodes: readonly FlowNodeDefinition[],
  lanes: readonly FlowLaneDefinition[]
): void {
  assertUnique(nodes.map((node) => node.nodeKey), 'duplicate_flow_node')
  assertUnique(lanes.map((laneDefinition) => laneDefinition.laneKey), 'duplicate_flow_lane')
  const laneKeys = new Set(lanes.map((laneDefinition) => laneDefinition.laneKey))
  for (const node of nodes) {
    if (node.kind === 'task' && !node.laneKey) throw new Error(`Task node '${node.nodeKey}' has no lane mapping`)
    if (node.laneKey && !laneKeys.has(node.laneKey)) throw new Error(`Flow node '${node.nodeKey}' references missing lane '${node.laneKey}'`)
    if (node.kind === 'task' && !node.workspaceKey) throw new Error(`Task node '${node.nodeKey}' has no workspace mapping`)
    if (node.kind === 'router' && !node.routerEvaluatorKey) throw new Error(`Router node '${node.nodeKey}' has no evaluator`)
    if (node.kind !== 'router' && node.routerEvaluatorKey) throw new Error(`Non-router node '${node.nodeKey}' declares an evaluator`)
    if (node.kind === 'task' && node.slaClass === 'none') throw new Error(`Task node '${node.nodeKey}' must declare an SLA class`)
    if (node.kind !== 'task' && node.slaClass !== 'none') throw new Error(`Logical node '${node.nodeKey}' cannot consume SLA`)
  }
}

export function validateFlowTemplate(
  definition: FlowTemplateDefinition,
  catalog: ReadonlyMap<string, FlowNodeDefinition>,
  lanes?: ReadonlyMap<string, FlowLaneDefinition>
): void {
  if (!definition.templateKey.trim() || !Number.isInteger(definition.version) || definition.version < 1) {
    throw new Error('Flow template key and positive version are required')
  }
  assertUnique([...definition.nodeKeys], 'duplicate_template_node')
  const nodeKeys = new Set(definition.nodeKeys)
  if (!nodeKeys.has(definition.startNodeKey)) throw new Error(`Flow template '${definition.templateKey}' has no start node`)
  if (!nodeKeys.has(definition.terminalNodeKey)) throw new Error(`Flow template '${definition.templateKey}' has no terminal node`)
  if (catalog.get(definition.startNodeKey)?.kind === 'terminal') throw new Error('Flow start node cannot be terminal')
  if (catalog.get(definition.terminalNodeKey)?.kind !== 'terminal') throw new Error('Flow terminal node must use terminal kind')
  for (const nodeKey of nodeKeys) {
    if (!catalog.has(nodeKey)) throw new Error(`Flow template references unknown node '${nodeKey}'`)
  }
  const resolvedCatalog = resolveTemplateCatalog(definition, catalog, lanes)

  const outgoing = new Map<string, FlowTemplateEdge[]>()
  const incoming = new Map<string, FlowTemplateEdge[]>()
  for (const templateEdge of definition.edges) {
    if (!nodeKeys.has(templateEdge.from) || !nodeKeys.has(templateEdge.to)) {
      throw new Error(`Flow template contains dangling edge '${templateEdge.from}' -> '${templateEdge.to}'`)
    }
    if (templateEdge.from === definition.terminalNodeKey) throw new Error('Flow terminal node cannot have outgoing edges')
    const source = resolvedCatalog.get(templateEdge.from)
    if (source?.kind === 'router' && !templateEdge.conditionKey) {
      throw new Error(`Router '${templateEdge.from}' has an outlet without a condition`)
    }
    if (source?.kind !== 'router' && templateEdge.conditionKey) throw new Error('Only Router outlets may declare conditions')
    outgoing.set(templateEdge.from, [...(outgoing.get(templateEdge.from) ?? []), templateEdge])
    incoming.set(templateEdge.to, [...(incoming.get(templateEdge.to) ?? []), templateEdge])
  }

  for (const nodeKey of nodeKeys) {
    if (nodeKey !== definition.startNodeKey && !(incoming.get(nodeKey)?.length)) {
      throw new Error(`Flow node '${nodeKey}' is unreachable because it has no incoming edge`)
    }
    if (nodeKey !== definition.terminalNodeKey && !(outgoing.get(nodeKey)?.length)) {
      throw new Error(`Flow node '${nodeKey}' cannot reach a terminal because it has no outgoing edge`)
    }
    if (resolvedCatalog.get(nodeKey)?.kind === 'router') {
      const outlets = outgoing.get(nodeKey) ?? []
      assertUnique(outlets.map((item) => item.conditionKey ?? ''), 'duplicate_router_outlet')
      if (outlets.length < 2) throw new Error(`Router '${nodeKey}' must have at least two outlets`)
      const reachableSets = outlets.map((item) => reachableFrom(item.to, outgoing))
      const convergence = [...reachableSets[0]].find((candidate) => reachableSets.every((set) => set.has(candidate)))
      if (!convergence) throw new Error(`Router '${nodeKey}' branches do not converge`)
    }
  }

  const reachable = reachableFrom(definition.startNodeKey, outgoing)
  for (const nodeKey of nodeKeys) {
    if (!reachable.has(nodeKey)) throw new Error(`Flow node '${nodeKey}' is not reachable from the start node`)
  }
  assertAcyclic(definition.startNodeKey, outgoing)
}

function resolveTemplateCatalog(
  definition: FlowTemplateDefinition,
  catalog: ReadonlyMap<string, FlowNodeDefinition>,
  lanes?: ReadonlyMap<string, FlowLaneDefinition>
) {
  if (!definition.laneBindings.length) throw new Error('Lane-owned flow templates must declare lane bindings')
  assertUnique(definition.laneBindings.map((binding) => binding.laneKey), 'duplicate_template_lane_binding')
  const templateNodeKeys = new Set(definition.nodeKeys)
  const boundNodeKeys = definition.laneBindings.flatMap((binding) => [...binding.nodeKeys])
  assertUnique(boundNodeKeys, 'duplicate_template_lane_node')
  for (const nodeKey of boundNodeKeys) {
    if (!templateNodeKeys.has(nodeKey)) throw new Error(`Flow lane binding references node '${nodeKey}' outside the template`)
  }
  const taskNodeKeys = definition.nodeKeys.filter((nodeKey) => catalog.get(nodeKey)?.kind === 'task')
  if (taskNodeKeys.some((nodeKey) => !boundNodeKeys.includes(nodeKey))) {
    throw new Error('Lane-owned flow templates must bind every task node exactly once')
  }
  const businessProfiles = new Set<string>()
  const resolved = new Map(catalog)
  for (const binding of definition.laneBindings) {
    if (!binding.nodeKeys.length) throw new Error(`Flow lane '${binding.laneKey}' has no nodes`)
    if (lanes && !lanes.has(binding.laneKey)) throw new Error(`Flow template references unknown lane '${binding.laneKey}'`)
    const isSystemLane = binding.laneKey === 'flow-system'
    if (isSystemLane) {
      if (binding.executionProfileKey !== 'flow_system' || binding.accountableRoleKey !== 'flow_system') {
        throw new Error('Flow system lane must use the flow_system execution profile and role')
      }
    } else {
      if (binding.executionProfileKey === 'flow_system') throw new Error('Business lanes cannot use the flow_system execution profile')
      if (businessProfiles.has(binding.executionProfileKey)) {
        throw new Error(`Execution profile '${binding.executionProfileKey}' owns more than one business lane`)
      }
      businessProfiles.add(binding.executionProfileKey)
    }
    for (const nodeKey of binding.nodeKeys) {
      const source = catalog.get(nodeKey)
      if (!source) continue
      if ((source.kind === 'router' || source.kind === 'terminal') !== isSystemLane) {
        throw new Error(`Flow node '${nodeKey}' has an invalid system lane binding`)
      }
      resolved.set(nodeKey, {
        ...source,
        laneKey: binding.laneKey,
        accountableRoleKey: binding.accountableRoleKey,
        executionProfileKey: binding.executionProfileKey
      })
    }
  }
  return resolved
}

function reachableFrom(
  start: string,
  outgoing: ReadonlyMap<string, readonly FlowTemplateEdge[]>
): Set<string> {
  const visited = new Set<string>()
  const pending = [start]
  while (pending.length) {
    const nodeKey = pending.pop()!
    if (visited.has(nodeKey)) continue
    visited.add(nodeKey)
    for (const item of outgoing.get(nodeKey) ?? []) pending.push(item.to)
  }
  return visited
}

function assertAcyclic(
  start: string,
  outgoing: ReadonlyMap<string, readonly FlowTemplateEdge[]>
): void {
  const visited = new Set<string>()
  const active = new Set<string>()
  const visit = (nodeKey: string) => {
    if (active.has(nodeKey)) throw new Error(`Flow template contains a cycle at '${nodeKey}'`)
    if (visited.has(nodeKey)) return
    active.add(nodeKey)
    for (const item of outgoing.get(nodeKey) ?? []) visit(item.to)
    active.delete(nodeKey)
    visited.add(nodeKey)
  }
  visit(start)
}

function assertUnique(values: readonly string[], code: string): void {
  if (new Set(values).size !== values.length) throw new Error(code)
}

import { Injectable } from '@nestjs/common'
import { QuickQuoteSuperBomNode } from './quick-quotation.entities'
import type { QuickQuoteSuperBomRule } from './quick-quotation.entities'
import type {
  QuickQuotationFactValue,
  SuperBomRuleCondition,
  SuperBomRuleConditionGroup,
  SuperBomRuleConditionLeaf,
  SuperBomRuleTraceEntry
} from './quick-quotation.types'

export interface SuperBomSliceInput {
  nodes: QuickQuoteSuperBomNode[]
  rules: QuickQuoteSuperBomRule[]
  facts: Map<string, QuickQuotationFactValue>
}

export interface SuperBomSliceLine {
  lineKey: string
  parentLineKey?: string
  sourceNodeKey: string
  nodeType: QuickQuoteSuperBomNode['nodeType']
  description: string
  specification?: string
  quantity: number
  unit: string
  position: number
  level: number
  included: boolean
  sourceType: 'super_bom' | 'rule'
  sourceReferences: string[]
  ruleTrace: SuperBomRuleTraceEntry[]
}

export interface SuperBomSliceResult {
  lines: SuperBomSliceLine[]
  trace: SuperBomRuleTraceEntry[]
  derivedFacts: Array<{ key: string; value: QuickQuotationFactValue; ruleId: string }>
}

interface MutableSliceState {
  node: QuickQuoteSuperBomNode
  included: boolean
  sourceType: 'super_bom' | 'rule'
  sourceReferences: string[]
  trace: SuperBomRuleTraceEntry[]
}

@Injectable()
export class SuperBomRuleEngineService {
  slice(input: SuperBomSliceInput): SuperBomSliceResult {
    const nodeByKey = new Map(input.nodes.map((node) => [node.nodeKey, node]))
    const state = new Map<string, MutableSliceState>(
      input.nodes.map((node) => [
        node.nodeKey,
        {
          node: cloneNode(node, node.nodeKey),
          included: node.baseIncluded,
          sourceType: 'super_bom' as const,
          sourceReferences: [`super-bom-node:${node.nodeKey}`],
          trace: [] as SuperBomRuleTraceEntry[]
        }
      ])
    )
    const globalTrace: SuperBomRuleTraceEntry[] = []
    const derivedFacts: SuperBomSliceResult['derivedFacts'] = []

    for (const rule of [...input.rules].filter((item) => item.active).sort(compareRules)) {
      const matched = evaluateCondition(rule.condition, input.facts)
      const trace: SuperBomRuleTraceEntry = {
        ruleId: requireEntityId(rule.id, 'super BOM rule'),
        ruleCode: rule.code,
        action: rule.action,
        targetNodeKey: rule.targetNodeKey,
        matched,
        factKeys: conditionFactKeys(rule.condition),
        message: rule.explanation
      }
      globalTrace.push(trace)
      const target = state.get(rule.targetNodeKey)
      if (!matched || !target) continue
      target.trace.push(trace)
      target.sourceType = 'rule'
      target.sourceReferences.push(`super-bom-rule:${rule.code}`)
      for (const fact of rule.payload?.derivedFacts ?? []) {
        input.facts.set(fact.key, fact.value)
        derivedFacts.push({ key: fact.key, value: fact.value, ruleId: requireEntityId(rule.id, 'super BOM rule') })
      }

      if (rule.action === 'include') {
        target.included = true
        includeAncestors(state, target.node.parentNodeKey, trace, rule.code)
      }
      if (rule.action === 'exclude') excludeSubtree(state, rule.targetNodeKey, trace, rule.code)
      if (rule.action === 'derive') {
        applyPayload(target.node, rule.payload)
      }
      if (rule.action === 'replace') {
        excludeSubtree(state, rule.targetNodeKey, trace, rule.code)
        const replacement = rule.payload?.replacementNodeKey
          ? state.get(rule.payload.replacementNodeKey)
          : undefined
        if (replacement) {
          replacement.included = true
          includeAncestors(state, replacement.node.parentNodeKey, trace, rule.code)
          replacement.sourceType = 'rule'
          replacement.sourceReferences.push(`super-bom-rule:${rule.code}`)
          replacement.trace.push({ ...trace, targetNodeKey: replacement.node.nodeKey })
          applyPayload(replacement.node, rule.payload)
        } else {
          const generatedKey = `${rule.targetNodeKey}__replacement__${rule.code}`
          const sourceNode = nodeByKey.get(rule.targetNodeKey)
          if (sourceNode && !state.has(generatedKey)) {
            const generated = cloneNode(sourceNode, generatedKey)
            applyPayload(generated, rule.payload)
            state.set(generatedKey, {
              node: generated,
              included: true,
              sourceType: 'rule',
              sourceReferences: [`super-bom-rule:${rule.code}`],
              trace: [{ ...trace, targetNodeKey: generatedKey }]
            })
          }
        }
      }
    }

    enforceReachableInclusion(state)

    const levels = calculateLevels([...state.values()].map((item) => item.node))
    const lines = [...state.values()]
      .map((item) => ({
        lineKey: item.node.nodeKey,
        parentLineKey: item.node.parentNodeKey,
        sourceNodeKey: item.node.nodeKey,
        nodeType: item.node.nodeType,
        description: item.node.description,
        specification: item.node.specification,
        quantity: item.node.quantity,
        unit: item.node.unit,
        position: item.node.position,
        level: levels.get(item.node.nodeKey) ?? 0,
        included: item.included,
        sourceType: item.sourceType,
        sourceReferences: [...new Set(item.sourceReferences)],
        ruleTrace: item.trace
      }))
      .sort((left, right) => left.level - right.level || left.position - right.position || left.lineKey.localeCompare(right.lineKey))

    return { lines, trace: globalTrace, derivedFacts }
  }
}

function excludeSubtree(
  state: Map<string, MutableSliceState>,
  rootNodeKey: string,
  trace: SuperBomRuleTraceEntry,
  ruleCode: string
): void {
  const excludedKeys = new Set([rootNodeKey])
  let changed = true
  while (changed) {
    changed = false
    for (const [nodeKey, item] of state) {
      if (item.node.parentNodeKey && excludedKeys.has(item.node.parentNodeKey) && !excludedKeys.has(nodeKey)) {
        excludedKeys.add(nodeKey)
        changed = true
      }
    }
  }
  for (const nodeKey of excludedKeys) {
    const item = state.get(nodeKey)
    if (!item) continue
    item.included = false
    item.sourceType = 'rule'
    item.sourceReferences.push(`super-bom-rule:${ruleCode}`)
    if (nodeKey !== rootNodeKey) item.trace.push({ ...trace, targetNodeKey: nodeKey })
  }
}

function includeAncestors(
  state: Map<string, MutableSliceState>,
  parentNodeKey: string | undefined,
  trace: SuperBomRuleTraceEntry,
  ruleCode: string
): void {
  const visited = new Set<string>()
  let key = parentNodeKey
  while (key && !visited.has(key)) {
    visited.add(key)
    const item = state.get(key)
    if (!item) return
    item.included = true
    item.sourceType = 'rule'
    item.sourceReferences.push(`super-bom-rule:${ruleCode}`)
    item.trace.push({ ...trace, targetNodeKey: key })
    key = item.node.parentNodeKey
  }
}

function enforceReachableInclusion(state: Map<string, MutableSliceState>): void {
  let changed = true
  while (changed) {
    changed = false
    for (const item of state.values()) {
      if (!item.included || !item.node.parentNodeKey) continue
      const parent = state.get(item.node.parentNodeKey)
      if (parent?.included) continue
      item.included = false
      changed = true
    }
  }
}

function evaluateCondition(
  condition: SuperBomRuleCondition,
  facts: Map<string, QuickQuotationFactValue>
): boolean {
  if (isLeaf(condition)) {
    const actual = facts.get(condition.factKey)
    if (condition.operator === 'exists') return actual !== undefined && actual !== null && actual !== ''
    if (condition.operator === 'not_exists') return actual === undefined || actual === null || actual === ''
    if (condition.operator === 'eq') return factEquals(actual, condition.value)
    if (condition.operator === 'neq') return !factEquals(actual, condition.value)
    if (condition.operator === 'in') return valueList(condition.value).some((value) => factEquals(actual, value))
    if (condition.operator === 'not_in') return !valueList(condition.value).some((value) => factEquals(actual, value))
    if (condition.operator === 'contains') {
      if (Array.isArray(actual)) return valueList(condition.value).every((value) => actual.includes(String(value)))
      return String(actual ?? '').toLocaleLowerCase().includes(String(condition.value ?? '').toLocaleLowerCase())
    }
    const actualNumber = numericValue(actual)
    const expectedNumber = numericValue(condition.value)
    if (actualNumber === undefined || expectedNumber === undefined) return false
    return condition.operator === 'gte' ? actualNumber >= expectedNumber : actualNumber <= expectedNumber
  }

  const group = condition as SuperBomRuleConditionGroup
  if (group.all && !group.all.every((item) => evaluateCondition(item, facts))) return false
  if (group.any && !group.any.some((item) => evaluateCondition(item, facts))) return false
  if (group.not && evaluateCondition(group.not, facts)) return false
  return Boolean(group.all?.length || group.any?.length || group.not)
}

function isLeaf(condition: SuperBomRuleCondition): condition is SuperBomRuleConditionLeaf {
  return 'factKey' in condition
}

function conditionFactKeys(condition: SuperBomRuleCondition): string[] {
  if (isLeaf(condition)) return [condition.factKey]
  return [...new Set([
    ...(condition.all ?? []).flatMap(conditionFactKeys),
    ...(condition.any ?? []).flatMap(conditionFactKeys),
    ...(condition.not ? conditionFactKeys(condition.not) : [])
  ])]
}

function factEquals(left: QuickQuotationFactValue | undefined, right: QuickQuotationFactValue | undefined): boolean {
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return [...left].sort().every((value, index) => value === [...right].sort()[index])
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()
  }
  return left === right
}

function valueList(value: QuickQuotationFactValue | undefined): QuickQuotationFactValue[] {
  return Array.isArray(value) ? value : [value ?? null]
}

function numericValue(value: QuickQuotationFactValue | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function applyPayload(node: QuickQuoteSuperBomNode, payload?: QuickQuoteSuperBomRule['payload']): void {
  if (!payload) return
  if (payload.description !== undefined) node.description = payload.description
  if (payload.specification !== undefined) node.specification = payload.specification
  if (payload.quantity !== undefined) node.quantity = payload.quantity
  if (payload.unit !== undefined) node.unit = payload.unit
}

function cloneNode(source: QuickQuoteSuperBomNode, nodeKey: string): QuickQuoteSuperBomNode {
  return Object.assign(new QuickQuoteSuperBomNode(), {
    ...source,
    id: undefined,
    nodeKey,
    metadata: { ...source.metadata }
  })
}

function calculateLevels(nodes: QuickQuoteSuperBomNode[]): Map<string, number> {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  const levels = new Map<string, number>()
  const visit = (node: QuickQuoteSuperBomNode, path: Set<string>): number => {
    const known = levels.get(node.nodeKey)
    if (known !== undefined) return known
    if (path.has(node.nodeKey)) throw new Error(`Super BOM contains a parent cycle at '${node.nodeKey}'`)
    if (!node.parentNodeKey) {
      levels.set(node.nodeKey, 0)
      return 0
    }
    const parent = byKey.get(node.parentNodeKey)
    if (!parent) throw new Error(`Super BOM node '${node.nodeKey}' references missing parent '${node.parentNodeKey}'`)
    const nextPath = new Set(path).add(node.nodeKey)
    const level = visit(parent, nextPath) + 1
    levels.set(node.nodeKey, level)
    return level
  }
  nodes.forEach((node) => visit(node, new Set()))
  return levels
}

function compareRules(left: QuickQuoteSuperBomRule, right: QuickQuoteSuperBomRule): number {
  return left.priority - right.priority || left.code.localeCompare(right.code)
}

function requireEntityId(id: string | undefined, label: string): string {
  if (!id) throw new Error(`${label} id is required`)
  return id
}

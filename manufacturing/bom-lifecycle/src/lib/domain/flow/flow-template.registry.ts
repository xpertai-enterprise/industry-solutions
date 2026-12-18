import { Injectable } from '@nestjs/common'
import { DomainRuleViolation } from '../errors'
import { FLOW_LANES } from './catalog/flow-lanes'
import { FLOW_NODES } from './catalog/flow-nodes'
import { CREATABLE_FLOW_TEMPLATES, FLOW_TEMPLATES, RETIRED_NOTICE_TEMPLATE_KEY } from './templates'
import type {
  FlowLaneDefinition,
  FlowNodeDefinition,
  FlowTemplateDefinition
} from './flow-template.types'
import { validateFlowCatalog, validateFlowTemplate } from './flow-template.validator'

@Injectable()
export class FlowTemplateRegistry {
  private readonly nodes = new Map(FLOW_NODES.map((node) => [node.nodeKey, node]))
  private readonly lanes = new Map(FLOW_LANES.map((laneDefinition) => [laneDefinition.laneKey, laneDefinition]))
  private readonly templates = new Map(
    FLOW_TEMPLATES.map((definition) => [versionedTemplateKey(definition.templateKey, definition.version), definition])
  )

  constructor() {
    validateFlowCatalog(FLOW_NODES, FLOW_LANES)
    for (const definition of FLOW_TEMPLATES) validateFlowTemplate(definition, this.nodes, this.lanes)
  }

  require(templateKey: string | undefined, version?: number): FlowTemplateDefinition {
    const resolvedKey = templateKey?.trim()
    if (!resolvedKey) {
      throw new DomainRuleViolation('flow_template_required', 'A flowTemplateKey is required for every Case')
    }
    const resolvedVersion = version ?? latestVersion(resolvedKey, FLOW_TEMPLATES)
    const definition = this.templates.get(versionedTemplateKey(resolvedKey, resolvedVersion))
    if (!definition) {
      throw new DomainRuleViolation(
        'flow_template_not_found',
        `Flow template '${resolvedKey}@${resolvedVersion}' was not found`
      )
    }
    return definition
  }

  requireForCreation(templateKey: string | undefined): FlowTemplateDefinition {
    const definition = this.require(templateKey)
    if (definition.templateKey === RETIRED_NOTICE_TEMPLATE_KEY) {
      throw new DomainRuleViolation('flow_template_retired', '该流程已停止新建 Case。')
    }
    return definition
  }

  node(nodeKey: string): FlowNodeDefinition {
    const definition = this.nodes.get(nodeKey)
    if (!definition) throw new DomainRuleViolation('flow_node_not_found', `Flow node '${nodeKey}' was not found`)
    return definition
  }

  nodeForTemplate(template: FlowTemplateDefinition, nodeKey: string): FlowNodeDefinition {
    const definition = this.node(nodeKey)
    const binding = template.laneBindings.find((candidate) => candidate.nodeKeys.includes(nodeKey))
    if (!binding) {
      if (definition.kind !== 'task') return { ...definition, laneKey: undefined }
      throw new DomainRuleViolation(
        'flow_node_not_found',
        `Flow node '${nodeKey}' has no lane binding in '${template.templateKey}@${template.version}'`
      )
    }
    return {
      ...definition,
      laneKey: binding.laneKey,
      accountableRoleKey: binding.accountableRoleKey,
      executionProfileKey: binding.executionProfileKey
    }
  }

  lane(laneKey: string): FlowLaneDefinition {
    const definition = this.lanes.get(laneKey)
    if (!definition) throw new DomainRuleViolation('flow_lane_not_found', `Flow lane '${laneKey}' was not found`)
    return definition
  }

  assertActionAvailable(
    templateKey: string | undefined,
    templateVersion: number | undefined,
    actionKey: string
  ): FlowNodeDefinition {
    const templateDefinition = this.require(templateKey, templateVersion)
    const nodeDefinition = templateDefinition.nodeKeys
      .map((nodeKey) => this.nodeForTemplate(templateDefinition, nodeKey))
      .find((candidate) => candidate.allowedActionKeys.includes(actionKey))
    if (!nodeDefinition) {
      throw new DomainRuleViolation(
        'flow_node_not_available',
        `Action '${actionKey}' is not available in flow template '${templateDefinition.templateKey}@${templateDefinition.version}'`
      )
    }
    return nodeDefinition
  }

  listOptions() {
    const latestTemplates = [...new Map(
      CREATABLE_FLOW_TEMPLATES
        .slice()
        .sort((left, right) => left.version - right.version)
        .map((definition) => [definition.templateKey, definition])
    ).values()]
    return latestTemplates.map((definition) => ({
      value: definition.templateKey,
      version: definition.version,
      caseType: definition.caseType,
      label: definition.title,
      description: definition.description,
      nodePreview: definition.nodeKeys.map((nodeKey) => {
        const nodeDefinition = this.nodeForTemplate(definition, nodeKey)
        return {
          nodeKey,
          kind: nodeDefinition.kind,
          title: nodeDefinition.title,
          laneKey: nodeDefinition.laneKey,
          accountableRoleKey: nodeDefinition.accountableRoleKey,
          executionProfileKey: nodeDefinition.executionProfileKey
        }
      })
    }))
  }
}

function latestVersion(templateKey: string, templates: readonly FlowTemplateDefinition[]): number {
  const versions = templates.filter((item) => item.templateKey === templateKey).map((item) => item.version)
  if (!versions.length) return 0
  return Math.max(...versions)
}

function versionedTemplateKey(templateKey: string, version: number): string {
  return `${templateKey}@${version}`
}

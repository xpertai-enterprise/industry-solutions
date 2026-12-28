export interface MiddlewareNodeSpec {
  key: string
  title: string
  provider: string
  options?: Record<string, unknown>
  required?: boolean
}

export const AGENT_OUTBOX_MIDDLEWARE_SPEC: MiddlewareNodeSpec = {
  key: 'Middleware_AgentOutbox',
  title: 'Agent 发件箱（站内提醒）',
  provider: 'agent-outbox'
}

export const AGENT_OUTBOX_NOTIFICATION_GUIDELINE =
  '当用户明确要求提醒或异步里程碑、阻断项需要人工关注时，调用 send_notification（默认仅站内通知，title 不超过 60 字，message 不超过 140 字，不得包含敏感明细）。'

export function suggestedAppRolesYaml(pluginName: string, roleKey: string) {
  return `    suggestedAppRoles:
      - pluginName: '${pluginName}'
        appName: bom-lifecycle
        roleKey: ${roleKey}`
}

export function indent(value: string, spaces: number) {
  const prefix = ' '.repeat(spaces)
  return value.split('\n').map((line) => `${prefix}${line}`).join('\n')
}

export function yamlScalar(value: unknown): string {
  if (typeof value === 'string') return `'${value.replace(/'/g, "''")}'`
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null) return 'null'
  if (Array.isArray(value)) return `[${value.map(yamlScalar).join(', ')}]`
  const entries = Object.entries(value as Record<string, unknown>)
  return `{ ${entries.map(([key, item]) => `${key}: ${yamlScalar(item)}`).join(', ')} }`
}

export function middlewareNode(spec: MiddlewareNodeSpec, x: number, y = 360) {
  return `  - type: workflow
    key: ${spec.key}
    position: { x: ${x}, y: ${y} }
    entity:
      type: middleware
      key: ${spec.key}
      title: ${spec.title}
      provider: ${spec.provider}
      required: ${spec.required ?? true}
      options: ${yamlScalar(spec.options ?? {})}`
}

export function workflowConnection(agentKey: string, middlewareKey: string) {
  return `  - type: workflow
    key: ${agentKey}/${middlewareKey}
    from: ${agentKey}
    to: ${middlewareKey}`
}

export function agentConnection(from: string, to: string) {
  return `  - type: agent
    key: ${from}/${to}
    from: ${from}
    to: ${to}
    required: true`
}

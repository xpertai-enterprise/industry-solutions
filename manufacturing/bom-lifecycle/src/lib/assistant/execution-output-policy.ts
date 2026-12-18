import { parse, stringify } from 'yaml'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'

export const EXECUTION_OUTPUT_MIDDLEWARE = 'bom_lifecycle_execution_output_policy'
export const DEFAULT_AGENT_OUTPUT_INSTRUCTIONS = '执行流程时不要向用户输出分析过程、推理说明或长篇分析结论；直接正确调用工具，将证据、分析和业务结果写入系统。结束时仅用 1–3 句简短报告执行结果；有失败或阻断时说明未完成事项和下一步，不能把调用成功或草稿保存说成审批完成。子 Agent 仅返回后续调用必需的引用 ID、状态和未解决项，不重复证据或字段清单。'
const START = '<bom-execution-output-policy>'
const END = '</bom-execution-output-policy>'
export const outputPolicyBlock = (instructions: string) => `${START}\n${instructions}\n${END}`
export function replaceOutputPolicy(text: string, instructions: string) {
  const cleaned = text.replace(/<bom-execution-output-policy>[\s\S]*?<\/bom-execution-output-policy>/g, '').trimEnd()
  return `${cleaned}\n\n${outputPolicyBlock(instructions)}`
}

/** One injection point covers primary, delegated, PBOM and operations agents alike. */
export function withExecutionOutputPolicy(template: XpertTemplateContribution, instructions = DEFAULT_AGENT_OUTPUT_INSTRUCTIONS): XpertTemplateContribution {
  if (!template.dslContent) return template
  const dsl = parse(template.dslContent) as {
    nodes: Array<{ type: string; key: string; position?: { x: number; y: number }; entity: Record<string, unknown> }>;
    connections: Array<{ type: string; key?: string; from: string; to: string }>
  }
  const key = 'Middleware_ExecutionOutputPolicy'
  if (!dsl.nodes.some(node => node.key === key)) dsl.nodes.push({ type: 'workflow', key, position: { x: 40, y: 900 }, entity: { type: 'middleware', key, title: '执行结果输出', provider: EXECUTION_OUTPUT_MIDDLEWARE, required: true, options: {} } })
  for (const node of dsl.nodes.filter(node => node.type === 'agent')) {
    node.entity['prompt'] = replaceOutputPolicy(String(node.entity['prompt'] ?? ''), instructions)
    if (!dsl.connections.some(c => c.from === node.key && c.to === key)) dsl.connections.push({ type: 'workflow', key: `${node.key}/${key}`, from: node.key, to: key })
  }
  return { ...template, dslContent: stringify(dsl, { lineWidth: 0 }) }
}

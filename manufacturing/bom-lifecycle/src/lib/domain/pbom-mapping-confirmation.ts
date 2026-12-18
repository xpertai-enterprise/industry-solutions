import { z } from 'zod/v3'

export const mappingDecisionSchema = z.object({
  nodeKey: z.string().min(1).max(180),
  superBomNodeKey: z.string().min(1).max(180).nullable(),
  confidence: z.number().min(0).max(1),
  reason: z.string().trim().min(1).max(600),
  quote: z.string().trim().max(1200)
}).strict()
export type MappingDecision = z.infer<typeof mappingDecisionSchema>
export type MappingInputNode = { nodeKey: string; name: string; parentNodeKey: string; text: string }
export type MappingInputTarget = { nodeKey: string; name: string; path: string }
export const submitMappingDecisionsSchema = z.object({ runId: z.string().uuid(), decisions: z.array(mappingDecisionSchema).max(50), complete: z.boolean().default(false) }).strict()

/** A delegated confirmation can only cover the explicitly authorized PBOM occurrences. */
export function mergeMappingDecisions(nodes: MappingInputNode[], targets: MappingInputTarget[], prior: MappingDecision[], input: MappingDecision[]) {
  const merged = new Map(prior.map(d => [d.nodeKey, d]))
  for (const decision of input) {
    const node = nodes.find(n => n.nodeKey === decision.nodeKey)
    if (!node) throw new Error('组件不属于本次授权范围，请复制上下文中的 nodeKey')
    if (decision.superBomNodeKey) {
      if (!targets.some(t => t.nodeKey === decision.superBomNodeKey)) throw new Error('目标不属于绑定的超级 BOM 版本')
      if (decision.confidence < 0.85 || !decision.quote || !node.text.includes(decision.quote)) throw new Error('自动确认需要置信度至少 0.85 和该组件原文证据；不确定时将 superBomNodeKey 设为 null')
    }
    const previous = merged.get(decision.nodeKey)
    if (previous && JSON.stringify(previous) !== JSON.stringify(decision)) throw new Error('已提交结论不能覆盖，请保留原结果')
    merged.set(decision.nodeKey, decision)
  }
  return [...merged.values()]
}

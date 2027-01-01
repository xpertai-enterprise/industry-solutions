import { Inject, Injectable, Optional } from '@nestjs/common'
import { SystemMessage } from '@langchain/core/messages'
import { AgentMiddlewareStrategy, PLUGIN_CONFIG_RESOLVER_TOKEN, type IPluginConfigResolver, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy, type AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { DEFAULT_AGENT_OUTPUT_INSTRUCTIONS, EXECUTION_OUTPUT_MIDDLEWARE, replaceOutputPolicy } from '../../assistant/execution-output-policy'
import { resolveBomLifecycleConfig, type BomLifecyclePluginConfig } from '../../bom-lifecycle.config'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'

@Injectable()
@AgentMiddlewareStrategy(EXECUTION_OUTPUT_MIDDLEWARE)
export class ExecutionOutputMiddleware implements IAgentMiddlewareStrategy {
  constructor(@Optional() @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN) private readonly configResolver?: IPluginConfigResolver) {}
  readonly meta = { name: EXECUTION_OUTPUT_MIDDLEWARE, label: { en_US: 'Execution output', zh_Hans: '执行结果输出' }, description: { en_US: 'Shared configurable reply instructions; no business tools.', zh_Hans: '统一各 Agent 的输出规则，不提供业务工具。' } }
  getToolNames(_options?: unknown): readonly string[] {
    return []
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): AgentMiddleware {
    return { name: this.meta.name, tools: [], wrapModelCall: async (request, handler) => {
      // Resolve per invocation so a config update also affects running/published assistants.
      const config = this.configResolver?.resolve<BomLifecyclePluginConfig>(BOM_LIFECYCLE_PLUGIN_NAME, { organizationId: context.organizationId ?? undefined, defaults: {} })
      const instructions = config ? resolveBomLifecycleConfig(config).agentOutputInstructions : DEFAULT_AGENT_OUTPUT_INSTRUCTIONS
      const system = request.systemMessage
      const content = system?.content ?? ''
      // Preserve non-text system blocks and metadata instead of flattening structured content.
      const updated = typeof content === 'string' ? replaceOutputPolicy(content, instructions) : [
        ...content.map(block => block.type === 'text' && typeof block['text'] === 'string' ? { ...block, text: block['text'].replace(/<bom-execution-output-policy>[\s\S]*?<\/bom-execution-output-policy>/g, '') } : block),
        { type: 'text' as const, text: replaceOutputPolicy('', instructions) }
      ]
      return handler({ ...request, systemMessage: new SystemMessage({ ...system, content: updated }) })
    } }
  }
}

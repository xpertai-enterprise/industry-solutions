import { Inject, Injectable, Optional } from '@nestjs/common'
import { type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import { AgentMiddlewareStrategy, type AgentMiddleware, type IAgentMiddlewareContext, type IAgentMiddlewareStrategy, type IPluginConfigResolver, PLUGIN_CONFIG_RESOLVER_TOKEN, type PromiseOrValue } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BomOntologySyncService } from '../../../application/capabilities/master-data/bom-ontology-sync.service'
import { resolveOntologySystemEnabled } from '../../../bom-lifecycle.config'
import { BOM_ONTOLOGY_SYNC_FEATURE, BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME, BOM_ONTOLOGY_SYNC_TOOL_NAMES } from '../../../constants'
import { defineAgentTool } from '../../core/define-agent-tool'
import { changeSummarySchema, confirmedSchema, masterDataToolFields, scopeFromMiddlewareContext, withMasterDataProgress } from '../../core/master-data-middleware.helpers'
import { ONTOLOGY_SYNC_ICON } from '../../core/middleware-icons'

const noInputSchema = z.object({}).strict()
const synchronizeSchema = z.object({
  confirmed: confirmedSchema,
  confirmOverwrite: z.boolean().default(false),
  changeSummary: changeSummarySchema
}).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME)
export class OntologySyncMiddleware implements IAgentMiddlewareStrategy {
  constructor(
    private readonly ontology: BomOntologySyncService,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly configResolver?: IPluginConfigResolver
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME,
    label: { en_US: 'BOM Ontology Sync', zh_Hans: '本体同步' },
    description: { en_US: 'Inspect and explicitly synchronize the governed BOM ontology to Data-Xpert.', zh_Hans: '读取受控 BOM 本体定义，并在明确确认后同步到 Data-Xpert。' },
    icon: ONTOLOGY_SYNC_ICON,
    features: [BOM_ONTOLOGY_SYNC_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_ONTOLOGY_SYNC_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromMiddlewareContext(context)
    if (!resolveOntologySystemEnabled(this.configResolver, scope)) {
      return { name: BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME, tools: [] }
    }
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(async () => JSON.stringify(await this.ontology.getWorkbench(scope)), masterDataToolFields(
        'ontology_sync_get_status', 'Read the governed local ontology definition, Data-Xpert status and recent synchronization runs.', noInputSchema
      )),
      defineAgentTool(async (input: z.infer<typeof synchronizeSchema>) => JSON.stringify(await this.ontology.synchronize(scope, {
        confirmOverwrite: input.confirmOverwrite
      })), masterDataToolFields(
        'ontology_sync_publish_definition', 'Synchronize and publish the governed BOM ontology definition to Data-Xpert. Explain overwrite impact and execute only after explicit user confirmation.', synchronizeSchema
      ))
    ]
    return withMasterDataProgress(BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME, new Set(['ontology_sync_publish_definition']), tools, context, ['base_data_administrator'])
  }
}

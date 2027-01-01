import { Injectable } from '@nestjs/common'
import { type TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  KnowledgebaseDocumentsRuntimeCapability,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { CaseKnowledgeScopeService } from '../../../application/nodes/source-package/case-knowledge-scope.service'
import { FourLayerKnowledgeService } from '../../../application/capabilities/knowledge/four-layer-knowledge.service'
import {
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES
} from '../../../constants'
import { defineAgentTool } from '../../core/define-agent-tool'
import {
  changeSummarySchema,
  confirmedSchema,
  connectedKnowledgebaseIds,
  masterDataToolFields,
  requireAgentKey,
  requireWorkspaceId,
  requireXpertId,
  scopeFromMiddlewareContext,
  withMasterDataProgress
} from '../../core/master-data-middleware.helpers'
import { KNOWLEDGE_GOVERNANCE_ICON } from '../../core/middleware-icons'

const caseId = z.string().uuid()
const page = z.number().int().min(1).max(10_000).default(1)
const pageSize = z.number().int().min(1).max(100).default(30)
const noInputSchema = z.object({}).strict()
const confirmedMutationSchema = z.object({ confirmed: confirmedSchema, changeSummary: changeSummarySchema }).strict()
const listDocumentsSchema = z.object({
  layer: z.enum(['source', 'requirement', 'domain', 'experience']),
  page,
  pageSize,
  search: z.string().trim().max(240).optional(),
  includeFolders: z.boolean().default(false)
}).strict()
const caseMutationSchema = z.object({ caseId, confirmed: confirmedSchema, changeSummary: changeSummarySchema }).strict()
const validateCaseSchema = z.object({ caseId, changeSummary: changeSummarySchema }).strict()
const moveDocumentSchema = z.object({
  caseId,
  documentId: z.string().trim().min(1).max(200),
  targetScope: z.enum(['case_specific', 'customer_shared']),
  sourceType: z.enum(['inquiry_form', 'technical_agreement', 'quotation', 'contract', 'technical_notice', 'bom', 'drawing', 'datasheet', 'plm', 'sap', 'human', 'other']),
  expectedVersion: z.number().int().positive().optional(),
  confirmed: confirmedSchema,
  changeSummary: changeSummarySchema
}).strict()

@Injectable()
@AgentMiddlewareStrategy(BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME)
export class KnowledgeGovernanceMiddleware implements IAgentMiddlewareStrategy {
  constructor(
    private readonly knowledge: FourLayerKnowledgeService,
    private readonly caseScopes: CaseKnowledgeScopeService
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
    label: { en_US: 'Knowledge Governance', zh_Hans: '四层知识治理' },
    description: { en_US: 'Maintain governed knowledge layers, Case folders and document placement.', zh_Hans: '维护四层知识库、Case 目录边界及受控文档归属。' },
    icon: KNOWLEDGE_GOVERNANCE_ICON,
    features: [BOM_KNOWLEDGE_GOVERNANCE_FEATURE]
  }

  getToolNames(_options?: unknown): readonly string[] {
    return BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES
  }

  createMiddleware(_options: unknown, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromMiddlewareContext(context)
    const fields = (name: typeof BOM_KNOWLEDGE_GOVERNANCE_TOOL_NAMES[number], description: string, schema: z.ZodTypeAny) => masterDataToolFields(name, description, schema)
    const tools: NonNullable<AgentMiddleware['tools']> = [
      defineAgentTool(async () => JSON.stringify(await this.knowledge.getStatus(context.workspaceId, connectedKnowledgebaseIds(context))), fields(
        'knowledge_governance_get_status', 'Read provisioning, connection and document counts for all four governed knowledge layers.', noInputSchema
      )),
      defineAgentTool(async () => JSON.stringify(await this.knowledge.initialize({
        workspaceId: requireWorkspaceId(context),
        xpertId: requireXpertId(context),
        agentKey: requireAgentKey(context),
        connectedKnowledgebaseIds: connectedKnowledgebaseIds(context),
        middlewareProviders: [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME]
      })), fields(
        'knowledge_governance_initialize', 'Initialize or repair the four managed knowledgebases and connect this Agent. Execute only after explicit user confirmation.', confirmedMutationSchema
      )),
      defineAgentTool(async (input: z.infer<typeof listDocumentsSchema>) => {
        const status = await this.knowledge.getStatus(requireWorkspaceId(context), connectedKnowledgebaseIds(context))
        const knowledgebaseId = status.layers.find((layer) => layer.key === input.layer)?.knowledgebaseId
        if (!knowledgebaseId) throw new Error(`知识层 ${input.layer} 尚未初始化`)
        const api = context.runtime?.capabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
        if (!api) throw new Error('KnowledgeDocument 运行时能力不可用')
        const result = await api.listDocuments({ knowledgebaseId, page: input.page, pageSize: input.pageSize, search: input.search, includeFolders: input.includeFolders })
        return JSON.stringify({
          knowledgebaseId,
          layer: input.layer,
          documents: result.documents.map((document) => ({
            id: document.id,
            name: document.name,
            type: document.type,
            status: document.status,
            disabled: document.disabled === true,
            folderPath: document.folderPath ?? null,
            version: document.version ?? null,
            chunkNum: document.chunkNum ?? null,
            processorType: document.processorType ?? null,
            updatedAt: document.updatedAt ?? null
          })),
          total: result.total,
          page: result.page,
          pageSize: result.pageSize
        })
      }, fields('knowledge_governance_list_documents', 'List compact KnowledgeDocument metadata in one managed layer. Binary upload remains a View operation.', listDocumentsSchema)),
      defineAgentTool(async (input: z.infer<typeof caseMutationSchema>) => JSON.stringify(await this.caseScopes.ensureCaseScope({
        workspaceId: requireWorkspaceId(context),
        xpertId: requireXpertId(context),
        agentKey: requireAgentKey(context),
        connectedKnowledgebaseIds: connectedKnowledgebaseIds(context),
        middlewareProviders: [BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME],
        caseId: input.caseId,
        scope
      })), fields('knowledge_governance_ensure_case_scope', 'Create or repair the four governed folder boundaries for one Case after explicit user confirmation.', caseMutationSchema)),
      defineAgentTool(async (input: z.infer<typeof validateCaseSchema>) => JSON.stringify(await this.caseScopes.validateCaseScope(input.caseId, scope)), fields(
        'knowledge_governance_validate_case_scope', 'Validate and persist the current health of all governed folder boundaries for one Case.', validateCaseSchema
      )),
      defineAgentTool(async (input: z.infer<typeof moveDocumentSchema>) => JSON.stringify(await this.caseScopes.moveDocumentToScope({
        caseId: input.caseId,
        targetScope: input.targetScope,
        documentId: input.documentId,
        sourceType: input.sourceType,
        expectedVersion: input.expectedVersion,
        scope
      })), fields('knowledge_governance_move_document', 'Move one existing KnowledgeDocument into a governed Case or customer-shared source folder after explicit user confirmation.', moveDocumentSchema))
    ]
    return withMasterDataProgress(BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME, new Set([
      'knowledge_governance_initialize', 'knowledge_governance_ensure_case_scope',
      'knowledge_governance_validate_case_scope', 'knowledge_governance_move_document'
    ]), tools, context, ['base_data_administrator'])
  }
}

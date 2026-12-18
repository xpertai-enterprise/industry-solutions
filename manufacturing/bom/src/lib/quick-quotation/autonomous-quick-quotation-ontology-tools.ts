import type { AgentMiddleware } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { bomArtifactName } from '../constants'
import { OntologyQueryService } from '../ontology-query.service'
import { defineAutonomousAgentTool as defineAgentTool } from './define-autonomous-agent-tool'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { defaultQuickQuotationOntologyResourceId } from './quick-quotation-ontology.mapper'
import { QuickQuotationOntologyService } from './quick-quotation-ontology.service'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import type { QuickQuotationScope, QuickQuotationFactValue } from './quick-quotation.types'

const idSchema = z.string().trim().min(1)
const entityTypeCodeSchema = z.enum([
  'quotation_project',
  'super_bom_version',
  'source_document',
  'drawing_observation',
  'material_characteristic',
  'product_feature',
  'pbom_root',
  'material',
  'project_material_summary',
  'technical_bom_revision',
  'technical_bom_line',
  'costing_revision',
  'costing_line',
  'quotation_revision'
])
const querySchema = z.object({
  projectId: idSchema,
  entityTypeCode: entityTypeCodeSchema,
  query: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(50).default(20)
}).strict()
const neighborhoodSchema = z.object({
  projectId: idSchema,
  entityTypeCode: entityTypeCodeSchema,
  externalKey: z.string().trim().min(1).max(500)
}).strict()
const projectSchema = z.object({ projectId: idSchema }).strict()
const similarProjectsSchema = z.object({
  projectId: idSchema,
  topK: z.number().int().min(1).max(10).default(5)
}).strict()

export interface AutonomousQuickQuotationOntologyToolServices {
  projectService: QuickQuotationProjectService
  costingService: QuickQuotationCostingService
  ontologyQueryService: OntologyQueryService
  ontologyService: QuickQuotationOntologyService
}

export function createAutonomousQuickQuotationOntologyTools(
  services: AutonomousQuickQuotationOntologyToolServices,
  scope: QuickQuotationScope,
  mode: 'autonomous' | 'workbench' = 'autonomous'
): NonNullable<AgentMiddleware['tools']> {
  const toolName = (action: string) =>
    bomArtifactName(
      mode === 'autonomous'
        ? `auto_quick_quotation_${action}`
        : `quick_quotation_${action}`
    )
  const queryOntology = defineAgentTool(
    async (input: z.infer<typeof querySchema>) => {
      const project = await services.projectService.getProject(scope, input.projectId)
      const resourceId = defaultQuickQuotationOntologyResourceId(project.projectNo)
      const result = await services.ontologyQueryService.queryEntities(scope, {
        resourceId,
        partitionKey: project.id,
        intent: `Answer the current Quick Quotation question about ${input.entityTypeCode}`,
        entityTypeCode: input.entityTypeCode,
        query: input.query,
        limit: input.limit
      })
      return JSON.stringify({
        code: 'quick_quotation_ontology_entities_loaded',
        projectId: project.id,
        resourceId,
        snapshotId: result.snapshotId,
        graphVersion: result.graphVersion,
        entityTypeCode: input.entityTypeCode,
        items: result.items.map((item) => ({
          externalKey: item.externalKey,
          label: item.label,
          score: item.score,
          attributes: item.attributes,
          evidence: item.evidence
        })),
        resolution: result.resolution
      })
    },
    {
      name: toolName('query_ontology'),
      description:
        'Query the current project semantic snapshot by entity type. Use it to answer semantic questions about facts, selected PBOM, technical BOM, costing, quotation, sources, or evidence.',
      schema: querySchema,
      verboseParsingErrors: true
    }
  )

  const getNeighborhood = defineAgentTool(
    async (input: z.infer<typeof neighborhoodSchema>) => {
      const project = await services.projectService.getProject(scope, input.projectId)
      const resourceId = defaultQuickQuotationOntologyResourceId(project.projectNo)
      const result = await services.ontologyQueryService.getEntityNeighborhood(scope, {
        resourceId,
        partitionKey: project.id,
        entityTypeCode: input.entityTypeCode,
        externalKey: input.externalKey
      })
      return JSON.stringify({
        code: 'quick_quotation_ontology_neighborhood_loaded',
        projectId: project.id,
        resourceId,
        snapshotId: result.snapshotId,
        entity: result.entity,
        relations: result.relations,
        relatedEntities: result.relatedEntities
      })
    },
    {
      name: toolName('get_ontology_neighborhood'),
      description:
        'Read the bounded one-hop semantic neighborhood of an exact project entity. Query entities first to obtain its externalKey.',
      schema: neighborhoodSchema,
      verboseParsingErrors: true
    }
  )

  const findSimilarProjects = defineAgentTool(
    async (input: z.infer<typeof similarProjectsSchema>) => {
      const project = await services.projectService.getProject(scope, input.projectId)
      const currentFeatures = Object.fromEntries(
        project.facts
          .filter((fact) => fact.status === 'confirmed')
          .map((fact) => [fact.key, factValueText(fact.value)])
          .filter((entry): entry is [string, string] => Boolean(entry[1]))
      )
      const items = await services.ontologyQueryService.findSimilarQuotationProjects(scope, {
        currentProjectId: project.id,
        currentFeatures,
        topK: input.topK
      })
      return JSON.stringify({
        code: 'quick_quotation_similar_projects_loaded',
        projectId: project.id,
        items,
        nextAction:
          'Use historical projects as evidence only. Revalidate current facts, PBOM eligibility, material prices, and margin before making a recommendation.'
      })
    },
    {
      name: toolName('find_similar_projects'),
      description:
        'Find semantically similar quotation projects in the current organization and return reusable PBOM and quotation experience with matched/different feature evidence.',
      schema: similarProjectsSchema,
      verboseParsingErrors: true
    }
  )

  const publishSnapshot = defineAgentTool(
    async (input: z.infer<typeof projectSchema>) => {
      const published = await services.ontologyService.publish(scope, input.projectId)
      return JSON.stringify({
        code: 'quick_quotation_semantic_snapshot_published',
        projectId: input.projectId,
        resourceId: published.resourceId,
        snapshotId: published.snapshotId,
        graphVersion: published.graphVersion,
        sourceVersion: published.sourceVersion,
        warnings: published.warnings,
        nextAction: 'Run the semantic quality gate before creating the quotation revision.'
      })
    },
    {
      name: toolName('publish_semantic_snapshot'),
      description:
        'Replace the current project partition in the organization BOM ontology dataset. Call after locking costing and whenever project facts or revision state change.',
      schema: projectSchema,
      verboseParsingErrors: true
    }
  )

  const checkQuality = defineAgentTool(
    async (input: z.infer<typeof projectSchema>) => {
      const project = await services.projectService.getProject(scope, input.projectId)
      if (!project.currentCostingRevisionId) {
        throw new Error('The project has no costing revision')
      }
      const costing = await services.costingService.getCostingRevision(
        scope,
        project.currentCostingRevisionId
      )
      const result = await services.ontologyQueryService.evaluateQuotationQualityGate(scope, {
        resourceId: defaultQuickQuotationOntologyResourceId(project.projectNo),
        partitionKey: project.id,
        project,
        costing
      })
      return JSON.stringify({
        code: result.passed
          ? 'quick_quotation_semantic_quality_passed'
          : 'quick_quotation_semantic_quality_blocked',
        projectId: project.id,
        ...result,
        nextAction: result.passed
          ? 'Create the quotation revision.'
          : 'Resolve every blocked check and publish a new semantic snapshot.'
      })
    },
    {
      name: toolName('check_semantic_quality'),
      description:
        'Run the mandatory ontology-backed pre-quotation quality gate. It checks snapshot freshness, feature conflicts, locked technical BOM, and fully priced locked costing.',
      schema: projectSchema,
      verboseParsingErrors: true
    }
  )

  return [
    queryOntology,
    getNeighborhood,
    findSimilarProjects,
    publishSnapshot,
    checkQuality
  ]
}

function factValueText(value: QuickQuotationFactValue): string | undefined {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null) return undefined
  return String(value)
}

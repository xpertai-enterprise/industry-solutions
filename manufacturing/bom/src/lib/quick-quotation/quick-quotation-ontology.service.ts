import { Injectable } from '@nestjs/common'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { QuickQuotationOntologyClient } from './quick-quotation-ontology.client'
import { defaultQuickQuotationOntologyResourceId, mapQuickQuotationOntology } from './quick-quotation-ontology.mapper'
import type { BomOntologyPublishRequest, BomOntologyPublishResponse } from './quick-quotation-ontology.types'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import type { QuickQuotationScope } from './quick-quotation.types'

@Injectable()
export class QuickQuotationOntologyService {
  constructor(
    private readonly projectService: QuickQuotationProjectService,
    private readonly costingService: QuickQuotationCostingService,
    private readonly ontologyClient: QuickQuotationOntologyClient
  ) {}

  async preview(
    scope: QuickQuotationScope,
    projectId: string
  ): Promise<{
    resourceId: string
    partitionKey: string
    payload: BomOntologyPublishRequest
  }> {
    const project = await this.projectService.getProject(scope, projectId)
    const [costing, quotation] = await Promise.all([
      project.currentCostingRevisionId
        ? this.costingService.getCostingRevision(scope, project.currentCostingRevisionId, true)
        : Promise.resolve(undefined),
      project.currentQuotationRevisionId
        ? this.costingService.getQuotationRevision(scope, project.currentQuotationRevisionId)
        : Promise.resolve(undefined)
    ])
    return {
      resourceId: defaultQuickQuotationOntologyResourceId(project.projectNo),
      partitionKey: project.id,
      payload: mapQuickQuotationOntology({ project, costing, quotation })
    }
  }

  async publish(
    scope: QuickQuotationScope,
    projectId: string,
    resourceId?: string
  ): Promise<
    BomOntologyPublishResponse & {
      sourceVersion: string
    }
  > {
    const definitionStatus = await this.ontologyClient.getDefinitionStatus(scope)
    if (definitionStatus.state === 'missing') {
      await this.ontologyClient.syncDefinition(scope, { confirmOverwrite: false })
    } else if (definitionStatus.state !== 'current') {
      throw new Error(
        `BOM ontology definition is '${definitionStatus.state}'; publish the current definition before publishing a project snapshot`
      )
    }
    const preview = await this.preview(scope, projectId)
    const published = await this.ontologyClient.publish(
      scope,
      resourceId?.trim() || preview.resourceId,
      preview.partitionKey,
      preview.payload
    )
    return {
      ...published,
      sourceVersion: preview.payload.sourceVersion
    }
  }
}

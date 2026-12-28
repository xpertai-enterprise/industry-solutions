import { z } from 'zod/v3'
import {
  ErpCoreError,
  erpDocumentRefSchema,
  erpEntityRefSchema,
  erpRevisionSchema,
  erpScopeSchema,
  type ErpScope
} from '@xpert-ai/erp-core'
import type { ProcurementScope } from './types.js'
import {
  toErpComparisonCaseRef,
  toErpRecommendationRef,
  toErpSourceDocumentRef,
  toErpSupplierQuoteRef
} from './erp-adapter.js'
import type { ProcurementQuoteComparisonService } from './procurement-quote-comparison.service.js'

export const procurementErpProjectionSchema = z
  .object({
    case: erpDocumentRefSchema,
    quotes: z.array(erpEntityRefSchema),
    recommendation: erpEntityRefSchema.nullable(),
    sources: z.array(erpEntityRefSchema)
  })
  .strict()

export type ProcurementErpProjection = z.infer<typeof procurementErpProjectionSchema>

export async function readProcurementErpProjection(
  service: ProcurementQuoteComparisonService,
  scope: ProcurementScope,
  erpScope: ErpScope,
  caseId: string,
  revision: number
): Promise<ProcurementErpProjection> {
  const currentRevision = erpRevisionSchema.parse(revision)
  const data = await service.getWorkbenchData(scope, { caseId })
  if (!('item' in data) || !data.item) {
    throw new ErpCoreError('invalid_reference', 'Procurement comparison case was not found')
  }
  const item = data.item
  const comparisonCase = item.case
  const quotes = item.supplierQuotes.map((quote) =>
    toErpSupplierQuoteRef(
      {
        id: quote.id,
        tenantId: quote.tenantId,
        organizationId: quote.organizationId,
        workspaceId: quote.workspaceId,
        projectId: quote.projectId,
        supplierName: quote.supplierName
      },
      erpScope,
      currentRevision
    )
  )
  const recommendation = item.recommendation
    ? toErpRecommendationRef(
        {
          id: item.recommendation.id,
          tenantId: item.recommendation.tenantId,
          organizationId: item.recommendation.organizationId,
          workspaceId: item.recommendation.workspaceId,
          projectId: item.recommendation.projectId
        },
        erpScope,
        currentRevision
      )
    : null
  const sources = item.documents.map((document) =>
    toErpSourceDocumentRef(
      {
        id: document.id,
        tenantId: document.tenantId,
        organizationId: document.organizationId,
        workspaceId: document.workspaceId,
        projectId: document.projectId,
        role: document.role,
        name: document.name
      },
      erpScope,
      currentRevision
    )
  )
  return procurementErpProjectionSchema.parse({
    case: toErpComparisonCaseRef(
      {
        id: comparisonCase.id,
        tenantId: comparisonCase.tenantId,
        organizationId: comparisonCase.organizationId,
        workspaceId: comparisonCase.workspaceId,
        projectId: comparisonCase.projectId,
        purchaseNo: comparisonCase.purchaseNo,
        status: comparisonCase.status
      },
      erpScope,
      currentRevision
    ),
    quotes,
    recommendation,
    sources
  })
}

export function erpScopeFromProcurementContext(scope: ProcurementScope): ErpScope {
  if (!scope.organizationId) throw new Error('ERP_ORGANIZATION_REQUIRED')
  return erpScopeSchema.parse({
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    ...(scope.workspaceId ? { workspaceId: scope.workspaceId } : {}),
    ...(scope.projectId ? { projectId: scope.projectId } : {})
  })
}

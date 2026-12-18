import type { JsonObject, LifecycleScope } from './types'
import type { CatalogSearchPage, CatalogSearchQuery } from './material-catalog'

/** Optional anti-corruption ports. Adapters live outside the domain package. */
export interface DocumentUnderstandingPort {
  recognize(input: { fileId: string; sourceType: string }, scope: LifecycleScope): Promise<JsonObject>
}

export interface ProductMasterPort {
  searchMaterials?(input: CatalogSearchQuery, scope: LifecycleScope): Promise<CatalogSearchPage>
  configuration(scope: LifecycleScope): { configured: boolean; mode: 'external' | 'internal'; apiBaseUrl?: string }
  findMaterial(input: { search?: string; materialNo?: string; characteristics?: JsonObject; limit?: number }, scope: LifecycleScope): Promise<JsonObject[]>
  submitMaterialRequest(input: JsonObject, scope: LifecycleScope, idempotencyKey: string): Promise<{ externalRequestId: string; status: string; system: string; snapshot?: JsonObject }>
  getMaterialRequest(externalRequestId: string, scope: LifecycleScope): Promise<{
    externalRequestId: string
    status: 'submitted' | 'approved' | 'coded' | 'rejected'
    materialNo?: string
    materialName?: string
    rejectionReason?: string
    system: string
    snapshot?: JsonObject
  }>
}

export interface PricingPort {
  configuration(scope: LifecycleScope): { configured: boolean; mode: 'external' | 'placeholder'; system: string; apiBaseUrl?: string }
  requestPrices(input: JsonObject, scope: LifecycleScope): Promise<{ configured: boolean; externalRequestId?: string; status: string; system: string; message?: string }>
  submitQuotation(input: JsonObject, scope: LifecycleScope): Promise<{ configured: boolean; externalQuotationId?: string; status: string; system: string; message?: string }>
  testConnection(scope: LifecycleScope): Promise<{ configured: boolean; status: string; system: string; message?: string }>
}

export interface ContractSigningPort {
  submitContract(input: JsonObject, scope: LifecycleScope): Promise<{ externalContractId: string }>
}

export interface ProductionExecutionPort {
  releaseProduction(input: JsonObject, scope: LifecycleScope): Promise<{ externalProductionId: string }>
}

export interface ProcessDispatchPort {
  dispatch(input: JsonObject, scope: LifecycleScope): Promise<JsonObject>
}

export const DOCUMENT_UNDERSTANDING_PORT = Symbol('BOM_LIFECYCLE_DOCUMENT_UNDERSTANDING_PORT')
export const PRODUCT_MASTER_PORT = Symbol('BOM_LIFECYCLE_PRODUCT_MASTER_PORT')
export const PRICING_PORT = Symbol('BOM_LIFECYCLE_PRICING_PORT')
export const CONTRACT_SIGNING_PORT = Symbol('BOM_LIFECYCLE_CONTRACT_SIGNING_PORT')
export const PRODUCTION_EXECUTION_PORT = Symbol('BOM_LIFECYCLE_PRODUCTION_EXECUTION_PORT')
export const PROCESS_DISPATCH_PORT = Symbol('BOM_LIFECYCLE_PROCESS_DISPATCH_PORT')

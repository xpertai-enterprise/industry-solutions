import { z } from 'zod/v3'

export const CATALOG_REMARK_FEATURE_KEY = 'source_remark'

const key = z.string().trim().min(1).max(160)
export const catalogDeclarationSchema = z.object({
  namespace: key, title: z.string().trim().min(1).max(300),
  plants: z.array(key).min(1).max(100), materialClasses: z.array(key).min(1).max(1000),
  exportedAt: z.string().datetime(), validUntil: z.string().datetime(),
  expectedCount: z.number().int().min(1).max(100000), complete: z.boolean()
}).strict().superRefine((v, ctx) => {
  if (Date.parse(v.validUntil) <= Date.parse(v.exportedAt)) ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'catalog_validity_invalid' })
  if (new Set(v.plants).size !== v.plants.length || new Set(v.materialClasses).size !== v.materialClasses.length) ctx.addIssue({ code: 'custom', message: 'catalog_scope_duplicate' })
})
export type CatalogDeclaration = z.infer<typeof catalogDeclarationSchema>
export function catalogDeclarationTimeIssues(declaration: Pick<CatalogDeclaration, 'exportedAt' | 'validUntil'>, now = Date.now()) {
  const issues: { field: 'exportedAt' | 'validUntil'; code: string }[] = []
  if (Date.parse(declaration.exportedAt) > now) issues.push({ field: 'exportedAt', code: 'catalog_exported_in_future' })
  if (Date.parse(declaration.validUntil) <= now) issues.push({ field: 'validUntil', code: 'catalog_expired' })
  return issues
}
export const catalogValueSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.array(z.union([z.string(), z.number().finite(), z.boolean()])), z.null()])
export const catalogFeatureSchema = z.object({ key, value: catalogValueSchema, unit: z.string().trim().max(40).optional(), row: z.number().int().positive() }).strict()
export const catalogMaterialSchema = z.object({
  materialNo: key, version: key, name: z.string().trim().min(1).max(500), plant: key, materialClass: key,
  unit: z.string().trim().min(1).max(40), status: z.enum(['active', 'inactive']),
  componentRoles: z.array(key).default([]), aliases: z.array(key).default([]),
  features: z.array(catalogFeatureSchema).max(1000), row: z.number().int().positive()
}).strict()
export type CatalogMaterial = z.infer<typeof catalogMaterialSchema>
export type CatalogFeature = z.infer<typeof catalogFeatureSchema>
export interface CatalogIssue { code: string; sheet: string; row: number; field?: string }
export interface CatalogInspection { fileName: string; fileHash: string; declaration: CatalogDeclaration; materials: CatalogMaterial[]; issues: CatalogIssue[]; canPublish: boolean }
export interface CatalogCoverage {
  snapshotId: string; contentHash: string; namespace: string; plants: string[]; materialClasses: string[];
  complete: boolean; validUntil: string; exportedAt: string; count: number
}
export interface CatalogSearchQuery { materialClass?: string; plant?: string; namespace?: string; search?: string; offset?: number; limit?: number }
export interface CatalogMaterialRecord extends CatalogMaterial { id: string; snapshotId: string; namespace: string; contentHash: string }
export interface CatalogSearchPage {
  items: CatalogMaterialRecord[]; total: number; offset: number; limit: number; nextOffset: number | null;
  coverage: CatalogCoverage[]; complete: boolean; reasons: string[]
}
export const materialIdentity = (material: Pick<CatalogMaterial, 'plant' | 'materialNo' | 'version'>) => JSON.stringify([material.plant, material.materialNo, material.version])

export function catalogCoverageComplete(coverage: CatalogCoverage[], query: CatalogSearchQuery, now = Date.now()) {
  const reasons: string[] = []
  if (!query.materialClass || !query.plant || !query.namespace) reasons.push('catalog_scope_unresolved')
  if (!coverage.length) reasons.push('catalog_not_published')
  if (coverage.some(c => !c.complete)) reasons.push('catalog_incomplete')
  if (coverage.some(c => Date.parse(c.validUntil) <= now || Date.parse(c.exportedAt) > now)) reasons.push('catalog_expired')
  return { complete: !reasons.length, reasons }
}

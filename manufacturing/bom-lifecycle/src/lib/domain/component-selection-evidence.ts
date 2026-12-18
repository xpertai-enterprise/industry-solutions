import { z } from 'zod/v3'

export const componentGraphDiagnosticsSchema = z.object({
  status: z.enum(['not_configured', 'available', 'degraded']), truncated: z.boolean(), warnings: z.array(z.string()),
  sources: z.array(z.object({ documentId: z.string(), sourceVersion: z.string(), status: z.string() })),
  relations: z.array(z.object({ source: z.string(), target: z.string(), type: z.string(), documentId: z.string(), documentIds: z.array(z.string()).optional() })),
  entities: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), nodeKey: z.string().optional() })),
  evidencePaths: z.array(z.object({ rootId: z.string(), nodeKey: z.string(), entityId: z.string().optional(), complete: z.boolean(), relations: z.number(), warnings: z.array(z.string()) })).optional()
})
export const componentRuleEvidenceSchema = z.object({
  fingerprint: z.string(), complete: z.boolean(), conflict: z.boolean(),
  scope: z.object({ productFamilyKey: z.string(), superBomVersion: z.string(), sourceMaterialNo: z.string().optional(), materialClass: z.string().optional(), componentRole: z.string().optional(), nodeType: z.string().optional(), featureSnapshot: z.record(z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.union([z.string(), z.number(), z.boolean()]))])).optional() }),
  rules: z.array(z.object({ id: z.string(), revision: z.number(), contentHash: z.string(), targetMaterialNo: z.string(), priority: z.number(), autoBindAllowed: z.boolean(), applicable: z.boolean(), reasons: z.array(z.string()) })),
  preferredTarget: z.string().optional()
})

import { z } from 'zod/v3'
import { structureDescriptorSchema } from './bom-structure'
export * from './bom-structure'

export const structureEvidenceSchema = z.object({
  score: z.number().min(0).max(100), matched: z.array(z.string()), unknown: z.array(z.string()),
  descriptor: structureDescriptorSchema, rootId: z.string().uuid(), nodeKey: z.string(), revision: z.number(), contentHash: z.string()
})
export const structureSearchSchema = z.object({
  version: z.literal('structure-first-v1'), complete: z.boolean(), scanned: z.number(), roots: z.number(),
  eligible: z.number(), rejected: z.number(), unknown: z.number(), returned: z.number(),
  pages: z.number(), budget: z.number(), sourceFingerprint: z.string(), warnings: z.array(z.string())
})

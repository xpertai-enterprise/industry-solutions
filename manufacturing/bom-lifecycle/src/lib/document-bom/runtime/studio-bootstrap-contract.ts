import { z } from 'zod/v3'
import { documentBomTabSchema, localizedTextSchema, studioSnapshotSchema } from '../contracts'
import { DOCUMENT_PRODUCT_PHASES } from './contracts'

/** An explicit overview, not an incomplete StudioSnapshot with empty business results. */
export const studioBootstrapSchema = studioSnapshotSchema.pick({ mode: true, blueprint: true, case: true }).extend({
  page: z.number().int().positive().default(1), pageSize: z.number().int().positive().default(20), total: z.number().int().nonnegative().default(0),
  products: z.array(z.object({
    id: z.string(), lineNo: z.string(), name: localizedTextSchema, model: z.string(),
    phase: z.enum(DOCUMENT_PRODUCT_PHASES), revision: z.number(), nextTab: documentBomTabSchema
  }).strict()),
  sources: z.array(z.object({ id: z.string(), name: z.string(), status: z.string() }).strict())
}).strict()
export type StudioBootstrap = z.infer<typeof studioBootstrapSchema>

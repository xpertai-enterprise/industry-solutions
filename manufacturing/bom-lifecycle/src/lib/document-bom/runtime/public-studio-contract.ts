import { z } from 'zod/v3'
import { studioBootstrapSchema } from './studio-bootstrap-contract'

export const PUBLIC_STUDIO_TABLE = 'public_studio'

// Keep visitor payloads independent of the editable studio's evidence, sources and action contracts.
export const publicStudioSchema = studioBootstrapSchema.pick({
  case: true, page: true, pageSize: true, total: true, products: true
}).extend({
  selectedId: z.string().uuid().nullable(),
  features: z.array(z.object({ name: z.string(), value: z.union([z.string(), z.number(), z.boolean()]), unit: z.string().optional() })),
  bom: z.object({
    page: z.number().int().positive(), pageSize: z.number().int().positive(), total: z.number().int().nonnegative(),
    lines: z.array(z.object({
      level: z.number().int(), materialName: z.string().nullish(), materialNo: z.string().nullish(),
      quantity: z.number().finite(), unit: z.string()
    }))
  }).nullable()
})
export type PublicStudio = z.infer<typeof publicStudioSchema>

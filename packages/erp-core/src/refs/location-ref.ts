import { z } from 'zod'
import { erpEntityRefSchema } from './entity-ref.js'

export const erpLocationRefSchema = erpEntityRefSchema.extend({ kind: z.literal('location') })
export type ErpLocationRef = z.infer<typeof erpLocationRefSchema>

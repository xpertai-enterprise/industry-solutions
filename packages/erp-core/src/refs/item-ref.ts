import { z } from 'zod'
import { erpEntityRefSchema } from './entity-ref.js'

export const erpItemRefSchema = erpEntityRefSchema.extend({ kind: z.literal('item') })
export type ErpItemRef = z.infer<typeof erpItemRefSchema>

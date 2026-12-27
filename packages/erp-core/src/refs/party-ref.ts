import { z } from 'zod'
import { erpEntityRefSchema } from './entity-ref.js'

export const erpPartyRefSchema = erpEntityRefSchema.extend({ kind: z.literal('party') })
export type ErpPartyRef = z.infer<typeof erpPartyRefSchema>

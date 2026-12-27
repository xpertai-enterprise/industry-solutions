import { z } from 'zod'
import { erpIdSchema } from './ids.js'
import { erpDecimalSchema } from './money.js'

export const erpQuantitySchema = z
  .object({
    value: erpDecimalSchema,
    unitId: erpIdSchema,
  })
  .strict()

export type ErpQuantity = z.infer<typeof erpQuantitySchema>

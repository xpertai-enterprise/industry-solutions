import { z } from 'zod'

const DECIMAL_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
const CURRENCY_PATTERN = /^[A-Z]{3,10}$/

export const erpDecimalSchema = z
  .string()
  .trim()
  .regex(DECIMAL_PATTERN, 'Decimal values must be represented as canonical strings')
  .brand<'ErpDecimal'>()

export type ErpDecimal = z.infer<typeof erpDecimalSchema>

export const erpCurrencyCodeSchema = z
  .string()
  .trim()
  .regex(CURRENCY_PATTERN, 'Currency codes must be uppercase ISO-like codes')
  .brand<'ErpCurrencyCode'>()

export type ErpCurrencyCode = z.infer<typeof erpCurrencyCodeSchema>

export const erpMoneySchema = z
  .object({
    amount: erpDecimalSchema,
    currency: erpCurrencyCodeSchema,
  })
  .strict()

export type ErpMoney = z.infer<typeof erpMoneySchema>

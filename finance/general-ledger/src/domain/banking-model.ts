import { z } from 'zod'
import { MAX_LINE_FEN } from './amount.js'

const text = (length: number) =>
  z
    .string()
    .trim()
    .max(length)
    .refine((s) => !s.includes('\0'))
const required = (length: number) => text(length).refine(Boolean)
const key = required(160)
const amount = z.number().int().min(-MAX_LINE_FEN).max(MAX_LINE_FEN)
const day = z
  .string()
  .regex(/^\d{4}-\d\d-\d\d$/)
  .refine((s) => Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s)
export const bankProviders = ['bank', 'alipay', 'wechat', 'wecom', 'ledger'] as const
export const bankKinds = ['normal', 'fee', 'refund', 'reversal'] as const
export const bankFields = [
  'date',
  'transaction',
  'amount',
  'inflow',
  'outflow',
  'direction',
  'currency',
  'kind',
  'summary',
  'category'
] as const
export type BankField = (typeof bankFields)[number]
export type BankMapping = Partial<Record<BankField, string>>
export const bankLineSchema = z
  .object({
    row: z.number().int().min(2).max(1000000),
    transaction: required(120),
    date: day,
    currency: z.string().regex(/^[A-Z]{3}$/),
    kind: z.enum(bankKinds),
    summary: text(240),
    category: text(80).optional(),
    amount: amount.refine((n) => n !== 0)
  })
  .strict()
export type ImportRow = z.infer<typeof bankLineSchema>
export type BankProvider = (typeof bankProviders)[number]
const opening = z
  .object({
    kind: z.literal('open'),
    name: required(80),
    code: z.string().regex(/^\d{4,8}$/),
    type: z.enum(['cash', 'bank']),
    bank: text(80),
    tail: z.string().regex(/^(?:\d{4})?$/),
    currency: z.literal('CNY'),
    start: day,
    opening: amount
  })
  .strict()
const source = z
  .object({
    kind: z.literal('import'),
    accountId: key,
    provider: z.enum(bankProviders),
    file: required(180),
    mapping: z.record(z.enum(bankFields), required(100)).optional(),
    rows: z.array(bankLineSchema).min(1).max(500)
  })
  .strict()
const allocation = z
  .object({ bankId: key, ledgerId: key, amount: z.number().int().positive().max(MAX_LINE_FEN) })
  .strict()
export const bankingSchema = z
  .object({
    type: z.literal('banking'),
    op: z.discriminatedUnion('kind', [
      opening,
      z.object({ kind: z.literal('opening'), accountId: key, opening: amount }).strict(),
      z.object({ kind: z.literal('retire'), accountId: key, date: day }).strict(),
      z.object({ kind: z.literal('resume'), accountId: key }).strict(),
      z.object({ kind: z.literal('assign'), accountId: key, ledgerIds: z.array(key).min(1).max(500) }).strict(),
      source,
      z.object({ kind: z.literal('exclude'), accountId: key, bankId: key, reason: required(240) }).strict(),
      z.object({ kind: z.literal('match'), accountId: key, rows: z.array(allocation).min(1).max(500) }).strict(),
      z.object({ kind: z.literal('undo'), accountId: key, matchId: key, reason: required(240) }).strict(),
      z
        .object({
          kind: z.literal('explain'),
          accountId: key,
          side: z.enum(['bank', 'ledger']),
          lineId: key,
          reason: required(240),
          owner: required(60)
        })
        .strict(),
      z
        .object({
          kind: z.literal('sign'),
          accountId: key,
          date: day,
          balance: z.number().int().safe(),
          note: required(240)
        })
        .strict()
    ])
  })
  .strict()
export type BankingCommand = z.infer<typeof bankingSchema>
export type BankAccount = Omit<z.infer<typeof opening>, 'kind'> & { id: string; end?: string }
export type BankRow = ImportRow & { id: string; duplicateOf?: string; excluded?: string }
export type BankBatch = Omit<z.infer<typeof source>, 'kind' | 'rows'> & { id: string; period: string; rows: BankRow[] }
export type BankMatch = z.infer<typeof allocation> & { id: string; accountId: string; period: string; undone?: string }
export type BankNote = {
  accountId: string
  lineId: string
  side: 'bank' | 'ledger'
  period: string
  owner: string
  reason: string
  remaining: number
}
export type BankStatement = {
  accountId: string
  date: string
  opening: number
  balance: number
  ledger: number
  bankAdjusted: number
  ledgerAdjusted: number
  entries: {
    id: string
    date: string
    amount: number
    side: 'bank' | 'ledger'
    remaining: number
    reason?: string
    owner?: string
  }[]
  matches: string[]
}
export type BankSign = BankStatement & { actor: string; note: string; revision: number }
export type BankingState = {
  accounts: BankAccount[]
  batches: BankBatch[]
  assignments: { ledgerId: string; accountId: string }[]
  matches: BankMatch[]
  notes: BankNote[]
  signs: BankSign[]
}
export function emptyBanking(): BankingState {
  return { accounts: [], batches: [], assignments: [], matches: [], notes: [], signs: [] }
}

import { tool } from '@langchain/core/tools'
import { z } from 'zod'
import { bindings } from './capabilities.js'
import { displayFields } from './tool-display.js'

const yuan = z.string().regex(/^[0-9]{1,14}(?:\.[0-9]{1,2})?$/, '金额请使用非负元数字符串，最多两位小数。')
const side = z.enum(['debit', 'credit'])
const notes =
  '只复算给出的数字，来源可为查账工具或用户明确的假设。金额用非负元数字符串，不带千分位或单位，不自动读取账簿。'

function cents(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}
function fixed(amount: bigint): string {
  const s = (amount < 0n ? -amount : amount).toString().padStart(3, '0')
  return (amount < 0n ? '-' : '') + s.slice(0, -2) + '.' + s.slice(-2)
}
function ratio(n: bigint, d: bigint) {
  // Exact percentage or percentage-point difference, rounded once to two places.
  const abs = n < 0n ? -n : n
  const result = (abs * 10000n + d / 2n) / d
  return fixed(n < 0n ? -result : result)
}
function response(fields: object) {
  return JSON.stringify({ source: 'supplied_figures', unit: 'CNY', writes: false, ...fields })
}

const cashSchema = z
  .object({
    available: yuan.describe('测算起点资金。仅比较回款影响可用账面余额，测安全余量需确认已剔除受限款'),
    inflows: yuan.describe('测算起点之后、期末前假设实际收回的金额，不含已计入起点余额的回款'),
    committed: yuan.optional().describe('明确的同期刚性付款计划。未知请省略，不能从应付余额推定'),
    reserve: yuan.optional().describe('明确的最低留存要求。未知请省略，不能用上期余额代替')
  })
  .strict()

const movementSchema = z
  .object({
    openingSide: side.describe('期初方向，余额为零时取 debit'),
    opening: yuan.describe('期初余额绝对值'),
    debits: yuan.describe('本期借方发生额'),
    credits: yuan.describe('本期贷方发生额')
  })
  .strict()

const journalSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            account: z.string().trim().min(1).max(64).describe('科目名称或编码'),
            side,
            amount: yuan
          })
          .strict()
      )
      .min(1)
      .max(100)
      .describe('单张凭证按原始顺序列出所有分录行。')
  })
  .strict()

const marginSchema = z
  .object({
    priorRevenue: yuan,
    priorCost: yuan,
    currentRevenue: yuan,
    currentCost: yuan
  })
  .strict()

export const calculators = {
  director: () =>
    tool(
      ({ available, inflows, committed, reserve }: z.infer<typeof cashSchema>) => {
        const start = cents(available)
        const collection = cents(inflows)
        if (committed === undefined || reserve === undefined) {
          const afterPayments = committed === undefined ? null : start - cents(committed)
          return response({
            basis: 'collection_sensitivity',
            assumedCollection: fixed(collection),
            cashWithoutCollections: fixed(start),
            cashWithCollections: fixed(start + collection),
            committed: committed === undefined ? null : fixed(cents(committed)),
            reserve: reserve === undefined ? null : fixed(cents(reserve)),
            closingCash: afterPayments === null ? null : fixed(afterPayments + collection),
            closingCashWithoutCollections: afterPayments === null ? null : fixed(afterPayments),
            headroomAfterReserve: null,
            headroomWithoutCollections: null,
            limit:
              'cashWithCollections 与 cashWithoutCollections 仅比较回款影响，均未扣款。' +
              (committed === undefined ? '缺同期付款计划，不能预测期末余额。' : '期末金额另扣已给定的付款计划。') +
              (reserve === undefined ? '缺最低留存要求。' : '') +
              '未知项不按零处理，无法判断安全余量或付款能力。假设回款不代表到账。'
          })
        }
        const beforeCollections = start - cents(committed) - cents(reserve)
        const headroom = beforeCollections + collection
        return response({
          basis: 'forecast_only',
          closingCash: fixed(headroom + cents(reserve)),
          headroomAfterReserve: fixed(headroom),
          headroomWithoutCollections: fixed(beforeCollections),
          limit: 'Period totals only. Check payment dates separately.'
        })
      },
      {
        ...displayFields(bindings.director.tool, { zh_Hans: '测算资金余量', en_US: 'Estimate cash headroom' }),
        schema: cashSchema,
        verboseParsingErrors: true,
        description:
          '只比较回款与延迟时，传 available、inflows 即可。付款计划或最低留存未提供就省略对应参数，不能猜测或填零。' +
          '两者均明确时才测算期末余量及资金缺口。回款仅为假设，不证明到账或记账。' +
          notes
      }
    ),
  accountant: () =>
    tool(
      ({ openingSide, opening, debits, credits }: z.infer<typeof movementSchema>) => {
        const closing = (openingSide === 'debit' ? 1n : -1n) * cents(opening) + cents(debits) - cents(credits)
        return response({
          closingSide: closing === 0n ? 'zero' : closing > 0n ? 'debit' : 'credit',
          closingAmount: fixed(closing < 0n ? -closing : closing)
        })
      },
      {
        ...displayFields(bindings.accountant.tool, {
          zh_Hans: '复算科目期末余额',
          en_US: 'Recalculate the closing account balance'
        }),
        schema: movementSchema,
        verboseParsingErrors: true,
        description: '从同一科目的期初余额及本期借贷发生额计算期末余额与方向。账面应收余额不能证明逾期。' + notes
      }
    ),
  reviewer: () =>
    tool(
      ({ lines }: z.infer<typeof journalSchema>) => {
        let debit = 0n,
          credit = 0n
        const zeroLines: number[] = []
        const accounts = new Map<string, { debit: number[]; credit: number[] }>()
        lines.forEach(({ account, side, amount }, i) => {
          const n = cents(amount)
          if (n === 0n) zeroLines.push(i + 1)
          if (side === 'debit') debit += n
          else credit += n
          const rows = accounts.get(account) ?? { debit: [], credit: [] }
          rows[side].push(i + 1)
          accounts.set(account, rows)
        })
        const bothSides = [...accounts.values()].filter((v) => v.debit.length && v.credit.length)
        return response({
          debit: fixed(debit),
          credit: fixed(credit),
          debitMinusCredit: fixed(debit - credit),
          balanced: debit === credit && debit > 0n && !zeroLines.length,
          zeroLines,
          sameAccountBothSidesForReview: bothSides,
          scope: 'Arithmetic only. No evidence verified or approval given.'
        })
      },
      {
        ...displayFields(bindings.reviewer.tool, { zh_Hans: '复核凭证借贷平衡', en_US: 'Check journal balance' }),
        schema: journalSchema,
        verboseParsingErrors: true,
        description: '复算一张凭证借贷差额并标出零金额行、同科目双向行，行号从 1 起。疑点需复核原始依据。' + notes
      }
    ),
  analyst: () =>
    tool(
      ({ priorRevenue, priorCost, currentRevenue, currentCost }: z.infer<typeof marginSchema>) => {
        const r0 = cents(priorRevenue),
          r1 = cents(currentRevenue),
          c0 = cents(priorCost),
          c1 = cents(currentCost)
        const g0 = r0 - c0,
          g1 = r1 - c1
        return response({
          priorGrossProfit: fixed(g0),
          currentGrossProfit: fixed(g1),
          grossProfitChange: fixed(g1 - g0),
          revenueContribution: fixed(r1 - r0),
          costContribution: fixed(c0 - c1),
          priorMarginPercent: r0 ? ratio(g0, r0) : null,
          currentMarginPercent: r1 ? ratio(g1, r1) : null,
          changePercentagePoints: r0 && r1 ? ratio(g1 * r0 - g0 * r1, r1 * r0) : null
        })
      },
      {
        ...displayFields(bindings.analyst.tool, { zh_Hans: '分析毛利变动', en_US: 'Analyze gross profit changes' }),
        schema: marginSchema,
        verboseParsingErrors: true,
        description: '比较两期同口径收入与营业成本，计算毛利、变动贡献和毛利率百分点。收入为零时相关比率为空。' + notes
      }
    )
}

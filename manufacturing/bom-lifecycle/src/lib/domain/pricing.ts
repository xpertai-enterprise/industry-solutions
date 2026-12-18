import type { PriceSource } from '../infrastructure/entities'

export interface CostingInputLine {
  lineKey: string
  materialNo?: string
  materialName: string
  quantity: number
  unit: string
  unitPrice?: number
  priceConditionId?: string
  priceSource: PriceSource
}

export interface CostingAssumptions {
  scrapRate: number
  laborCost: number
  depreciationCost: number
  energyCost: number
  otherManufacturingCost: number
  salesCost: number
  targetGrossMarginRate: number
  taxRate: number
}

export interface CalculatedCostingLine extends CostingInputLine {
  materialAmount: number
  scrapAmount: number
  totalAmount: number
}

export interface CostingCalculation {
  lines: CalculatedCostingLine[]
  summary: {
    materialCost: number
    scrapCost: number
    manufacturingCost: number
    salesCost: number
    totalCost: number
    grossMarginAmount: number
    quotationSubtotal: number
    taxAmount: number
    quotationTotal: number
  }
  issues: Array<{ code: string; severity: 'warning' | 'error'; target?: string; message: string }>
}

export const DEFAULT_COSTING_ASSUMPTIONS: CostingAssumptions = {
  scrapRate: 0.03,
  laborCost: 0,
  depreciationCost: 0,
  energyCost: 0,
  otherManufacturingCost: 0,
  salesCost: 0,
  targetGrossMarginRate: 0.15,
  taxRate: 0.13
}

export function calculateCosting(lines: CostingInputLine[], input: Partial<CostingAssumptions> = {}): CostingCalculation {
  const assumptions = normalizeCostingAssumptions(input)
  const calculated = lines.map((line) => {
    const materialAmount = roundMoney(line.unitPrice === undefined ? 0 : line.quantity * line.unitPrice)
    const scrapAmount = roundMoney(materialAmount * assumptions.scrapRate)
    return { ...line, materialAmount, scrapAmount, totalAmount: roundMoney(materialAmount + scrapAmount) }
  })
  const materialCost = roundMoney(calculated.reduce((sum, line) => sum + line.materialAmount, 0))
  const scrapCost = roundMoney(calculated.reduce((sum, line) => sum + line.scrapAmount, 0))
  const manufacturingCost = roundMoney(assumptions.laborCost + assumptions.depreciationCost + assumptions.energyCost + assumptions.otherManufacturingCost)
  const salesCost = roundMoney(assumptions.salesCost)
  const totalCost = roundMoney(materialCost + scrapCost + manufacturingCost + salesCost)
  const quotationSubtotal = assumptions.targetGrossMarginRate >= 1
    ? totalCost
    : roundMoney(totalCost / Math.max(0.000001, 1 - assumptions.targetGrossMarginRate))
  const grossMarginAmount = roundMoney(quotationSubtotal - totalCost)
  const taxAmount = roundMoney(quotationSubtotal * assumptions.taxRate)
  const issues = calculated
    .filter((line) => line.priceSource === 'unpriced' || line.unitPrice === undefined)
    .map((line) => ({
      code: 'material_price_missing', severity: 'error' as const, target: line.lineKey,
      message: `物料 ${line.materialNo || line.materialName} 尚未匹配到受控价格`
    }))
  return {
    lines: calculated,
    summary: {
      materialCost, scrapCost, manufacturingCost, salesCost, totalCost,
      grossMarginAmount, quotationSubtotal, taxAmount,
      quotationTotal: roundMoney(quotationSubtotal + taxAmount)
    },
    issues
  }
}

export function normalizeCostingAssumptions(input: Partial<CostingAssumptions>): CostingAssumptions {
  const result = { ...DEFAULT_COSTING_ASSUMPTIONS, ...input }
  for (const key of ['scrapRate', 'targetGrossMarginRate', 'taxRate'] as const) {
    if (!Number.isFinite(result[key]) || result[key] < 0 || result[key] >= 1) throw new Error(`${key} 必须在 0（含）到 1（不含）之间`)
  }
  for (const key of ['laborCost', 'depreciationCost', 'energyCost', 'otherManufacturingCost', 'salesCost'] as const) {
    if (!Number.isFinite(result[key]) || result[key] < 0) throw new Error(`${key} 不能为负数`)
  }
  return result
}

export function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 10_000) / 10_000
}

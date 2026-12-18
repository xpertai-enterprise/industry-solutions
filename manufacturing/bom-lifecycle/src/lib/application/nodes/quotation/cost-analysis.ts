import type { JsonObject } from '../../../domain/types'

export interface TechnicalCostSourceLine {
  lineKey: string
  parentLineKey?: string
  level: number
  componentRole?: string
  materialNo?: string
  materialName?: string
  materialReferenceStatus: 'formal' | 'placeholder'
  quantity: number
  unit: string
  featureSnapshot?: JsonObject
}

export interface CostedSourceLine {
  id: string
  lineKey: string
  materialNo?: string
  materialName: string
  quantity: number
  unit: string
  unitPrice?: string
  materialAmount: string
  scrapAmount: string
  totalAmount: string
  priceSource: 'price_list' | 'manual' | 'unpriced'
}

export interface CostAnalysisLine {
  id: string
  position: number
  lineKey: string
  parentLineKey: string | null
  level: number
  rowType: 'assembly' | 'material'
  componentRole: string | null
  materialNo: string
  materialName: string
  specification: string | null
  materialReferenceStatus: 'formal' | 'placeholder'
  quantity: number
  unit: string
  unitPrice: number | null
  materialAmount: number
  scrapAmount: number
  totalAmount: number
  priceSource: 'price_list' | 'manual' | 'unpriced' | 'aggregate'
}

export function buildCostAnalysisLines(technicalLines: TechnicalCostSourceLine[], costingLines: CostedSourceLine[]): CostAnalysisLine[] {
  const technicalByKey = new Map(technicalLines.map((line) => [line.lineKey, line]))
  const costingByKey = new Map(costingLines.map((line) => [line.lineKey, line]))
  const childrenByParent = new Map<string, TechnicalCostSourceLine[]>()
  for (const line of technicalLines) {
    const parent = line.parentLineKey && technicalByKey.has(line.parentLineKey) ? line.parentLineKey : ''
    childrenByParent.set(parent, [...(childrenByParent.get(parent) ?? []), line])
  }
  for (const children of childrenByParent.values()) children.sort(compareTechnicalLines)

  const totals = new Map<string, { materialAmount: number; scrapAmount: number; totalAmount: number }>()
  const visiting = new Set<string>()
  const calculate = (lineKey: string): { materialAmount: number; scrapAmount: number; totalAmount: number } => {
    const cached = totals.get(lineKey)
    if (cached) return cached
    if (visiting.has(lineKey)) return { materialAmount: 0, scrapAmount: 0, totalAmount: 0 }
    visiting.add(lineKey)
    const own = costingByKey.get(lineKey)
    const result = (childrenByParent.get(lineKey) ?? []).reduce((sum, child) => {
      const childTotal = calculate(child.lineKey)
      return {
        materialAmount: sum.materialAmount + childTotal.materialAmount,
        scrapAmount: sum.scrapAmount + childTotal.scrapAmount,
        totalAmount: sum.totalAmount + childTotal.totalAmount
      }
    }, {
      materialAmount: own ? Number(own.materialAmount) : 0,
      scrapAmount: own ? Number(own.scrapAmount) : 0,
      totalAmount: own ? Number(own.totalAmount) : 0
    })
    visiting.delete(lineKey)
    totals.set(lineKey, result)
    return result
  }

  const ordered: TechnicalCostSourceLine[] = []
  const emitted = new Set<string>()
  const append = (line: TechnicalCostSourceLine) => {
    if (emitted.has(line.lineKey)) return
    emitted.add(line.lineKey)
    ordered.push(line)
    for (const child of childrenByParent.get(line.lineKey) ?? []) append(child)
  }
  for (const root of childrenByParent.get('') ?? []) append(root)
  for (const line of [...technicalLines].sort(compareTechnicalLines)) append(line)

  return ordered.map((line, index) => {
    const costing = costingByKey.get(line.lineKey)
    const children = childrenByParent.get(line.lineKey) ?? []
    const total = calculate(line.lineKey)
    return {
      id: costing?.id ?? `technical:${line.lineKey}`,
      position: index + 1,
      lineKey: line.lineKey,
      parentLineKey: line.parentLineKey ?? null,
      level: line.level,
      rowType: children.length ? 'assembly' : 'material',
      componentRole: line.componentRole ?? null,
      materialNo: line.materialNo ?? costing?.materialNo ?? '',
      materialName: line.materialName || costing?.materialName || line.componentRole || line.lineKey,
      specification: technicalSpecification(line.featureSnapshot),
      materialReferenceStatus: line.materialReferenceStatus,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: costing?.unitPrice === undefined ? null : Number(costing.unitPrice),
      materialAmount: round(total.materialAmount),
      scrapAmount: round(total.scrapAmount),
      totalAmount: round(total.totalAmount),
      priceSource: children.length ? 'aggregate' : costing?.priceSource ?? 'unpriced'
    }
  })
}

function compareTechnicalLines(left: TechnicalCostSourceLine, right: TechnicalCostSourceLine) {
  return left.lineKey.localeCompare(right.lineKey, undefined, { numeric: true, sensitivity: 'base' })
}

function technicalSpecification(snapshot?: JsonObject): string | null {
  if (!snapshot) return null
  for (const key of ['specification', 'spec', 'model', 'materialSpecification']) {
    const value = snapshot[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  const attributes = snapshot['attributes']
  if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
    const text = primitiveEntries(attributes as JsonObject)
    if (text) return text
  }
  return primitiveEntries(snapshot)
}

function primitiveEntries(value: JsonObject): string | null {
  const text = Object.entries(value)
    .filter(([, item]) => typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')
    .slice(0, 4)
    .map(([key, item]) => `${key}=${String(item)}`)
    .join(' · ')
  return text || null
}

function round(value: number) { return Math.round((value + Number.EPSILON) * 10_000) / 10_000 }

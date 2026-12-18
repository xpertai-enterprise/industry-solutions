import type {
  ImportedMasterRow,
  MatchExceptionDraft,
  MatchInvoiceInput,
  MatchUpdate,
  ReconciliationComputation
} from './types'

export type RuleSnapshot = {
  ruleCode: string
  ruleType: 'matching' | 'enrichment' | 'exception'
  priority: number
  conditionJson: Record<string, unknown>
  actionJson: Record<string, unknown>
}

export type ReconciliationInput = {
  sapRows: MatchInvoiceInput[]
  goldenRows: MatchInvoiceInput[]
  customerMaster: ImportedMasterRow[]
  materialMaster: ImportedMasterRow[]
  rules: RuleSnapshot[]
}

export function computeReconciliation(input: ReconciliationInput): ReconciliationComputation {
  const tolerance = resolveTolerance(input.rules)
  const customerMap = new Map(input.customerMaster.map((row) => [normalize(row.entryKey), row.data]))
  const materialMap = new Map(input.materialMaster.map((row) => [normalize(row.entryKey), row.data]))
  const usedGolden = new Set<string>()
  const updates: MatchUpdate[] = []
  const exceptions: MatchExceptionDraft[] = []

  for (const sap of input.sapRows) {
    const customer = sap.customerCode ? customerMap.get(normalize(sap.customerCode)) : undefined
    const material = sap.materialCode ? materialMap.get(normalize(sap.materialCode)) : undefined
    const enriched = enrich(sap, customer, material, input.rules)
    const golden = findGoldenMatch(enriched, input.goldenRows, usedGolden, tolerance)
    const rowExceptions: MatchExceptionDraft[] = []
    let grossDifference = enriched.grossAmount
    let taxDifference = enriched.taxAmount
    let netDifference = enriched.netAmount

    if (!golden) {
      rowExceptions.push({
        invoiceRecordId: sap.id,
        type: 'missing_golden_invoice',
        severity: 'high',
        title: `金税侧缺少发票 ${sap.invoiceNo}`,
        reason: '未找到引用 SAP 发票号、客户税号、金额与日期均满足条件的金税记录。',
        evidence: evidence(enriched),
        aiSuggestion: '核对是否漏开、红冲或跨期开票；确认后选择补票或跨期处理。'
      })
    } else {
      usedGolden.add(golden.id)
      grossDifference = roundMoney(enriched.grossAmount - golden.grossAmount)
      taxDifference = roundMoney(enriched.taxAmount - golden.taxAmount)
      netDifference = roundMoney(enriched.netAmount - golden.netAmount)
      if (Math.abs(grossDifference) > tolerance) {
        rowExceptions.push({
          invoiceRecordId: sap.id,
          type: 'amount_difference',
          severity: Math.abs(grossDifference) >= 1000 ? 'high' : 'medium',
          title: `价税合计差异 ${sap.invoiceNo}`,
          reason: `SAP 与金税价税合计相差 ${money(grossDifference)} 元，超过容差 ${money(tolerance)} 元。`,
          evidence: {
            sapGross: enriched.grossAmount,
            goldenGross: golden.grossAmount,
            difference: grossDifference
          },
          aiSuggestion: '检查折扣、红字冲销与开票拆分；必要时生成调整凭证草稿。'
        })
      }
      if (Math.abs(taxDifference) > tolerance) {
        rowExceptions.push({
          invoiceRecordId: sap.id,
          type: 'tax_difference',
          severity: Math.abs(taxDifference) >= 100 ? 'high' : 'medium',
          title: `税额差异 ${sap.invoiceNo}`,
          reason: `SAP 与金税税额相差 ${money(taxDifference)} 元。`,
          evidence: {
            sapTax: enriched.taxAmount,
            goldenTax: golden.taxAmount,
            difference: taxDifference
          },
          aiSuggestion: '核对税率、舍入及价税分离方式，再决定沿用或调整。'
        })
      }
      const goldenTaxNo = normalize(golden.customerTaxNo)
      const enrichedTaxNo = normalize(enriched.customerTaxNo)
      if (goldenTaxNo && enrichedTaxNo && goldenTaxNo !== enrichedTaxNo) {
        rowExceptions.push({
          invoiceRecordId: sap.id,
          type: 'customer_tax_mismatch',
          severity: 'high',
          title: `购方税号不一致 ${sap.invoiceNo}`,
          reason: 'SAP/客户主数据样例与金税购方纳税人识别号不一致。',
          evidence: { sapTaxNo: enriched.customerTaxNo, goldenTaxNo: golden.customerTaxNo },
          aiSuggestion: '暂停封账，核对客户主数据样例与票面购方信息。'
        })
      }
    }

    const missingFields = [
      !enriched.materialGroup && 'materialGroup',
      !enriched.invoiceUser && 'invoiceUser',
      !enriched.incomeType && 'incomeType'
    ].filter((value): value is string => Boolean(value))
    if (missingFields.length) {
      rowExceptions.push({
        invoiceRecordId: sap.id,
        type: 'missing_enrichment',
        severity: 'medium',
        title: `主数据映射缺失 ${sap.invoiceNo}`,
        reason: `缺少受控字段：${missingFields.join('、')}。`,
        evidence: { materialCode: sap.materialCode, missingFields },
        aiSuggestion: '补充物料/开票用户主数据，或在发票明细中提交受控草稿。'
      })
    }

    exceptions.push(...rowExceptions)
    updates.push({
      invoiceRecordId: sap.id,
      matchedRecordId: golden?.id,
      status: resolveStatus(Boolean(golden), rowExceptions),
      grossDifference,
      taxDifference,
      netDifference,
      materialGroup: enriched.materialGroup,
      invoiceUser: enriched.invoiceUser,
      incomeType: enriched.incomeType
    })
  }

  for (const golden of input.goldenRows) {
    if (usedGolden.has(golden.id)) continue
    exceptions.push({
      invoiceRecordId: golden.id,
      type: 'orphan_golden_invoice',
      severity: 'high',
      title: `金税发票无 SAP 记录 ${golden.invoiceNo}`,
      reason: '金税侧发票未能匹配到 SAP 销售发票记录。',
      evidence: evidence(golden),
      aiSuggestion: '检查 SAP 凭证是否跨期、被冲销或尚未过账。'
    })
  }

  const sapGross = roundMoney(input.sapRows.reduce((sum, row) => sum + row.grossAmount, 0))
  const goldenGross = roundMoney(input.goldenRows.reduce((sum, row) => sum + row.grossAmount, 0))
  const customerCount = new Set(input.sapRows.map((row) => row.customerCode).filter(Boolean)).size
  return {
    updates,
    exceptions,
    totals: {
      sapGross,
      goldenGross,
      differenceGross: roundMoney(sapGross - goldenGross),
      invoiceCount: input.sapRows.length,
      matchedCount: updates.filter((row) => row.status === 'matched').length,
      exceptionCount: exceptions.length,
      blockingCount: exceptions.filter((item) => item.severity === 'high').length,
      customerCount
    }
  }
}

function findGoldenMatch(
  sap: MatchInvoiceInput,
  goldenRows: MatchInvoiceInput[],
  used: Set<string>,
  tolerance: number
) {
  const invoiceKey = normalize(sap.invoiceNo)
  const exact = goldenRows.find((row) =>
    !used.has(row.id) &&
    (normalize(row.referenceInvoiceNo) === invoiceKey || normalize(row.invoiceNo) === invoiceKey)
  )
  if (exact) return exact
  return goldenRows.find((row) => {
    if (used.has(row.id)) return false
    if (!sap.customerTaxNo || normalize(row.customerTaxNo) !== normalize(sap.customerTaxNo)) return false
    if (Math.abs(row.grossAmount - sap.grossAmount) > tolerance) return false
    return daysApart(row.invoiceDate, sap.invoiceDate) <= 3
  })
}

function enrich(
  sap: MatchInvoiceInput,
  customer: ImportedMasterRow['data'] | undefined,
  material: ImportedMasterRow['data'] | undefined,
  rules: RuleSnapshot[]
): MatchInvoiceInput {
  const result: MatchInvoiceInput = {
    ...sap,
    customerName: sap.customerName || text(customer?.['customerName']),
    customerTaxNo: sap.customerTaxNo || text(customer?.['customerTaxNo']),
    materialName: sap.materialName || text(material?.['materialName']),
    materialGroup: sap.materialGroup || text(material?.['materialGroup']),
    invoiceUser: sap.invoiceUser || text(material?.['invoiceUser']),
    incomeType: sap.incomeType || text(material?.['incomeType'])
  }
  for (const rule of rules.filter((item) => item.ruleType === 'enrichment').sort((a, b) => a.priority - b.priority)) {
    const field = text(rule.conditionJson['field'])
    const equals = text(rule.conditionJson['equals'])
    const actual = field ? text(result[field as keyof MatchInvoiceInput]) : undefined
    if (!field || !equals || normalize(actual) !== normalize(equals)) continue
    const target = text(rule.actionJson['targetField'])
    const value = text(rule.actionJson['value'])
    if (target === 'materialGroup' || target === 'invoiceUser' || target === 'incomeType') {
      result[target] = value
    }
  }
  return result
}

function resolveStatus(matched: boolean, exceptions: MatchExceptionDraft[]) {
  if (!matched) return 'missing' as const
  if (exceptions.some((item) => item.type === 'amount_difference' || item.type === 'tax_difference' || item.type === 'customer_tax_mismatch')) {
    return 'difference' as const
  }
  if (exceptions.some((item) => item.type === 'missing_enrichment')) return 'mapping' as const
  return 'matched' as const
}

function resolveTolerance(rules: RuleSnapshot[]) {
  const configured = rules
    .filter((item) => item.ruleType === 'matching')
    .sort((a, b) => a.priority - b.priority)
    .map((item) => item.actionJson['tolerance'])
    .find((value) => typeof value === 'number' && Number.isFinite(value))
  return typeof configured === 'number' ? Math.max(0, configured) : 0.01
}

function evidence(row: MatchInvoiceInput) {
  return {
    invoiceNo: row.invoiceNo,
    customerCode: row.customerCode,
    customerTaxNo: row.customerTaxNo,
    invoiceDate: row.invoiceDate,
    grossAmount: row.grossAmount,
    taxAmount: row.taxAmount
  }
}

function daysApart(left?: string, right?: string) {
  if (!left || !right) return Number.POSITIVE_INFINITY
  const leftTime = new Date(left).getTime()
  const rightTime = new Date(right).getTime()
  if (!Number.isFinite(leftTime) || !Number.isFinite(rightTime)) return Number.POSITIVE_INFINITY
  return Math.abs(leftTime - rightTime) / 86_400_000
}

function normalize(value?: string | null) {
  return `${value ?? ''}`.trim().toUpperCase().replace(/\s+/g, '')
}

function text(value: unknown) {
  const normalized = typeof value === 'string' || typeof value === 'number' ? `${value}`.trim() : ''
  return normalized || undefined
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function money(value: number) {
  return roundMoney(value).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

import {
  arrayObjects,
  numberValue,
  objectValue,
  stringValue
} from './bridge'
import type {
  Batch,
  ExecutionReference,
  CustomerSummary,
  ExceptionCase,
  Invoice,
  JsonObject,
  Rule,
  Run,
  Totals
} from './types'

export function batchFrom(value: JsonObject): Batch {
  return {
    id: stringValue(value['id']),
    workspaceProjectId: optionalString(value['workspaceProjectId']),
    workspaceSyncStatus: stringValue(value['workspaceSyncStatus']) || 'unlinked',
    workspaceSyncError: optionalString(value['workspaceSyncError']),
    canRetryProject: value['canRetryProject'] === true,
    projectName: optionalString(value['projectName']),
    batchCode: stringValue(value['batchCode']),
    companyCode: stringValue(value['companyCode']),
    companyName: stringValue(value['companyName']),
    fiscalYear: numberValue(value['fiscalYear']),
    period: numberValue(value['period']),
    revisionNo: numberValue(value['revisionNo']),
    status: stringValue(value['status']),
    sourceReadiness: recordOfObjects(value['sourceReadiness']),
    totals: totalsFrom(objectValue(value['totals'])),
    sealedAt: optionalString(value['sealedAt']),
    rowVersion: numberValue(value['rowVersion'])
  }
}

export function invoiceFrom(value: JsonObject): Invoice {
  return {
    id: stringValue(value['id']),
    invoiceNo: stringValue(value['invoiceNo']),
    customerCode: optionalString(value['customerCode']),
    customerName: optionalString(value['customerName']),
    customerTaxNo: optionalString(value['customerTaxNo']),
    invoiceDate: optionalString(value['invoiceDate']),
    materialCode: optionalString(value['materialCode']),
    materialName: optionalString(value['materialName']),
    grossAmount: numberValue(value['grossAmount']),
    taxAmount: numberValue(value['taxAmount']),
    netAmount: numberValue(value['netAmount']),
    materialGroup: optionalString(value['materialGroup']),
    invoiceUser: optionalString(value['invoiceUser']),
    incomeType: optionalString(value['incomeType']),
    status: stringValue(value['status']),
    grossDifference: numberValue(value['grossDifference']),
    taxDifference: numberValue(value['taxDifference']),
    netDifference: numberValue(value['netDifference']),
    rowVersion: numberValue(value['rowVersion'])
  }
}

export function exceptionFrom(value: JsonObject): ExceptionCase {
  const severity = stringValue(value['severity'])
  return {
    id: stringValue(value['id']),
    invoiceRecordId: optionalString(value['invoiceRecordId']),
    type: stringValue(value['type']),
    severity: severity === 'high' || severity === 'low' ? severity : 'medium',
    status: stringValue(value['status']),
    title: stringValue(value['title']),
    reason: stringValue(value['reason']),
    evidence: objectValue(value['evidence']) ?? {},
    aiSuggestion: stringValue(value['aiSuggestion']),
    decision: optionalString(value['decision']),
    ownerId: optionalString(value['ownerId']),
    reviewNote: optionalString(value['reviewNote']),
    createdAt: optionalString(value['createdAt'])
  }
}

export function customerFrom(value: JsonObject): CustomerSummary {
  return {
    customerCode: stringValue(value['customerCode']),
    customerName: stringValue(value['customerName']),
    invoiceCount: numberValue(value['invoiceCount']),
    sapGross: numberValue(value['sapGross']),
    goldenGross: numberValue(value['goldenGross']),
    grossDifference: numberValue(value['grossDifference']),
    sapTax: numberValue(value['sapTax']),
    goldenTax: numberValue(value['goldenTax']),
    taxDifference: numberValue(value['taxDifference']),
    sapNet: numberValue(value['sapNet']),
    goldenNet: numberValue(value['goldenNet']),
    netDifference: numberValue(value['netDifference'])
  }
}

export function ruleFrom(value: JsonObject): Rule {
  const ruleType = stringValue(value['ruleType'])
  const status = stringValue(value['status'])
  return {
    id: stringValue(value['id']),
    ruleCode: stringValue(value['ruleCode']),
    name: stringValue(value['name']),
    ruleType: ruleType === 'enrichment' || ruleType === 'exception' ? ruleType : 'matching',
    status: status === 'paused' || status === 'draft' ? status : 'active',
    version: numberValue(value['version']),
    priority: numberValue(value['priority']),
    effectiveFrom: optionalString(value['effectiveFrom']),
    effectiveTo: optionalString(value['effectiveTo']),
    conditionJson: objectValue(value['conditionJson']) ?? {},
    actionJson: objectValue(value['actionJson']) ?? {},
    description: optionalString(value['description']),
    updatedAt: optionalString(value['updatedAt'])
  }
}

export function runFrom(value: JsonObject): Run {
  return {
    execution: executionFrom(value['execution']),
    id: stringValue(value['id']),
    status: stringValue(value['status']),
    phase: stringValue(value['phase']),
    progress: numberValue(value['progress']),
    jobId: optionalString(value['jobId']),
    metrics: objectValue(value['metrics']),
    startedAt: optionalString(value['startedAt']),
    finishedAt: optionalString(value['finishedAt']),
    errorMessage: optionalString(value['errorMessage']),
    createdAt: optionalString(value['createdAt'])
  }
}

export function totalsFrom(value?: JsonObject): Totals {
  return {
    sapGross: numberValue(value?.['sapGross']),
    goldenGross: numberValue(value?.['goldenGross']),
    differenceGross: numberValue(value?.['differenceGross']),
    invoiceCount: numberValue(value?.['invoiceCount']),
    matchedCount: numberValue(value?.['matchedCount']),
    exceptionCount: numberValue(value?.['exceptionCount']),
    blockingCount: numberValue(value?.['blockingCount']),
    customerCount: numberValue(value?.['customerCount'])
  }
}

export function overviewFrom(value: JsonObject) {
  return {
    batch: batchFrom(objectValue(value['batch']) ?? {}),
    totals: totalsFrom(objectValue(value['totals'])),
    sourceReadiness: recordOfObjects(value['sourceReadiness']),
    priorityExceptions: arrayObjects(value['priorityExceptions']).map(exceptionFrom),
    recentAudit: arrayObjects(value['recentAudit']),
    recentRuns: arrayObjects(value['recentRuns']).map(runFrom)
  }
}

function optionalString(value: Parameters<typeof stringValue>[0]) {
  const text = stringValue(value).trim()
  return text || undefined
}

function recordOfObjects(value: Parameters<typeof objectValue>[0]) {
  const source = objectValue(value) ?? {}
  return Object.fromEntries(
    Object.entries(source)
      .map(([key, item]) => [key, objectValue(item)])
      .filter((entry): entry is [string, JsonObject] => Boolean(entry[1]))
  )
}

export function executionFrom(value: JsonObject[string]): ExecutionReference | undefined {
  const record = objectValue(value)
  const conversationId = stringValue(record?.['conversationId']).trim()
  return conversationId ? { conversationId, threadId: optionalString(record?.['threadId']), executionId: optionalString(record?.['executionId']) } : undefined
}

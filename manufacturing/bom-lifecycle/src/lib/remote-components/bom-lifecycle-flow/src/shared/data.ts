import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../bridge'

export async function requestTable(
  table: string,
  caseId: string,
  page = 1,
  pageSize = 20,
  search = '',
  parameters: JsonObject = {}
) {
  const response = await remoteBridge.requestData({
    page,
    pageSize,
    ...(search ? { search } : {}),
    parameters: { table, caseId, ...parameters }
  })
  return {
    items: objectArray(response['items']),
    total: numberValue(response['total']),
    page,
    pageSize,
    meta: objectValue(response['meta'])
  }
}

/** Reads every cursor page from a bounded remote table without requesting an unbounded response. */
export async function requestAllTable(
  table: string,
  caseId: string,
  parameters: JsonObject = {},
  pageSize = 50,
  maxPages = 20
) {
  const items: JsonObject[] = []
  let total = 0
  let cursor = ''
  let meta: JsonObject | undefined
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await requestTable(table, caseId, page, pageSize, '', {
      ...parameters,
      ...(cursor ? { cursor } : {})
    })
    items.push(...result.items)
    total = result.total
    meta = result.meta
    const nextCursor = stringValue(result.meta?.['nextCursor'])
    if (!nextCursor || nextCursor === cursor) break
    cursor = nextCursor
  }
  return { items, total, page: 1, pageSize, meta }
}

export async function requestItem(table: string, caseId: string, parameters: JsonObject = {}) {
  const response = await remoteBridge.requestData({ parameters: { table, caseId, ...parameters } })
  return objectValue(response['item'])
}

export function uniqueKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function uuidKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16)
    const value = character === 'x' ? random : (random & 0x3) | 0x8
    return value.toString(16)
  })
}

export function actionData(result: JsonObject, key: string) {
  return objectValue(objectValue(result['data'])?.[key])
}

export function actionSucceeded(result: JsonObject) {
  return result['success'] === true
}

export function displayValue(value: JsonObject[keyof JsonObject]): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (value === null || value === undefined) return '—'
  if (Array.isArray(value)) return value.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join(', ')
  return JSON.stringify(value)
}

export function statusCode(value: JsonObject | undefined) {
  return stringValue(value?.['status'])
}

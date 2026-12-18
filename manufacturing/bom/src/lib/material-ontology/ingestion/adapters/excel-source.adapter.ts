import { Inject, Injectable, Optional } from '@nestjs/common'
import {
  WorkspaceFilesRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type AgentMiddlewareRuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import * as XLSX from 'xlsx'
import type { MaterialSourceAdapter, MaterialSourceReadRequest, SourceMaterialEnvelope } from '../../contracts'

@Injectable()
export class ExcelMaterialSourceAdapter implements MaterialSourceAdapter {
  readonly kind = 'excel' as const

  constructor(
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {}

  async *read(request: MaterialSourceReadRequest): AsyncIterable<SourceMaterialEnvelope> {
    if (!request.file) throw new Error('Excel material source requires a portable Workspace file reference')
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is unavailable')
    const file = await workspaceFiles.readRuntimeBuffer(request.file)
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: true })
    const sheetName = textOption(request.options, 'sheetName') ?? workbook.SheetNames[0]
    if (!sheetName) throw new Error('Excel material workbook has no worksheet')
    const sheet = workbook.Sheets[sheetName]
    if (!sheet) throw new Error(`Excel material worksheet was not found: ${sheetName}`)
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: null, raw: false })
    const keyField = textOption(request.options, 'externalKeyField')
    for (const [index, raw] of rows.entries()) {
      const values = portableRow(raw)
      const externalKey = keyField ? scalarText(values[keyField]) : firstMaterialKey(values)
      yield {
        sourceObject: sheetName,
        externalKey: externalKey ?? `row-${index + 2}`,
        values
      }
    }
  }
}

function portableRow(row: Record<string, unknown>) {
  const result: SourceMaterialEnvelope['values'] = {}
  for (const [key, value] of Object.entries(row)) {
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') result[key.trim()] = value
    else if (value instanceof Date) result[key.trim()] = value.toISOString()
  }
  return result
}

function firstMaterialKey(row: SourceMaterialEnvelope['values']) {
  const normalized = new Map(Object.entries(row).map(([key, value]) => [normalizeHeader(key), value]))
  for (const alias of ['materialno', 'materialnumber', 'materialcode', '物料号', '物料编码', 'matnr', 'partno', '零件号']) {
    const value = scalarText(normalized.get(normalizeHeader(alias)))
    if (value) return value
  }
  return undefined
}

function scalarText(value: SourceMaterialEnvelope['values'][string] | undefined) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function normalizeHeader(value: string) {
  return value.trim().toLocaleLowerCase().replace(/[\s_\-./()（）:：]+/g, '')
}

function textOption(options: MaterialSourceReadRequest['options'], key: string) {
  const value = options?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

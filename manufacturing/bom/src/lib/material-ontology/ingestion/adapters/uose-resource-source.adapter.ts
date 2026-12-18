import { Injectable } from '@nestjs/common'
import type { MaterialSourceAdapter, MaterialSourceReadRequest, SourceMaterialEnvelope } from '../../contracts'
import { UoseMaterialSourceClient } from '../uose-material-source.client'

@Injectable()
export class ErpResourceMaterialSourceAdapter implements MaterialSourceAdapter {
  readonly kind = 'uose_resource' as const

  constructor(private readonly client: UoseMaterialSourceClient) {}

  async *read(request: MaterialSourceReadRequest): AsyncIterable<SourceMaterialEnvelope> {
    const result = await this.client.readRows(request, {
      actionTypeCode: 'database.query_select',
      entityTypeCode: 'database_table',
      externalKeyField: 'material_no',
      sourceObject: 'material_master'
    })
    for (const [index, values] of result.rows.entries()) {
      yield {
        sourceObject: result.sourceObject,
        externalKey: scalar(values[result.externalKeyField]) ?? `erp-row-${index + 1}`,
        cursor: result.cursor,
        values
      }
    }
  }
}

@Injectable()
export class PlmMaterialSourceAdapter implements MaterialSourceAdapter {
  readonly kind = 'plm' as const

  constructor(private readonly client: UoseMaterialSourceClient) {}

  async *read(request: MaterialSourceReadRequest): AsyncIterable<SourceMaterialEnvelope> {
    const result = await this.client.readRows(request, {
      actionTypeCode: 'database.query_select',
      entityTypeCode: 'database_table',
      externalKeyField: 'part_number',
      sourceObject: 'plm_part'
    })
    for (const [index, values] of result.rows.entries()) {
      yield {
        sourceObject: result.sourceObject,
        externalKey: scalar(values[result.externalKeyField]) ?? `plm-row-${index + 1}`,
        cursor: result.cursor,
        values
      }
    }
  }
}

function scalar(value: SourceMaterialEnvelope['values'][string]) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined
}

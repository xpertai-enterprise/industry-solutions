import { Injectable } from '@nestjs/common'
import type { MaterialSourceAdapter, MaterialSourceReadRequest, SourceMaterialEnvelope } from '../../contracts'
import { UoseMaterialSourceClient } from '../uose-material-source.client'

@Injectable()
export class SapODataMaterialSourceAdapter implements MaterialSourceAdapter {
  readonly kind = 'sap_odata' as const

  constructor(private readonly client: UoseMaterialSourceClient) {}

  async *read(request: MaterialSourceReadRequest): AsyncIterable<SourceMaterialEnvelope> {
    const result = await this.client.readRows(request, {
      actionTypeCode: 'sap_odata.read_collection',
      entityTypeCode: 'sap_odata_entity_set',
      externalKeyField: 'MATNR',
      sourceObject: 'Product'
    })
    for (const [index, values] of result.rows.entries()) {
      const normalized = normalizeSapRow(values)
      yield {
        sourceObject: result.sourceObject,
        externalKey: scalar(normalized[result.externalKeyField]) ?? `sap-row-${index + 1}`,
        cursor: result.cursor,
        values: normalized
      }
    }
  }
}

function normalizeSapRow(values: SourceMaterialEnvelope['values']): SourceMaterialEnvelope['values'] {
  const result = { ...values }
  const characteristic = scalar(values['ATNAM'] ?? values['Characteristic'] ?? values['CharacteristicName'])
  const characteristicValue = scalar(values['ATWRT'] ?? values['CharacteristicValue'] ?? values['Value'])
  const characteristicUnit = scalar(values['MSEHI'] ?? values['CharacteristicUnit'] ?? values['Unit'])
  if (characteristic && characteristicValue) {
    // A SAP classification view often returns one row per Class /
    // Characteristic / Value. Project the characteristic name into a stable
    // source field so the normal mapping pipeline can resolve it against the
    // published attribute dictionary and preserve the remaining SAP columns
    // as evidence.
    result[characteristic] = characteristicUnit
      ? `${characteristicValue} ${characteristicUnit}`
      : characteristicValue
  }
  return result
}

function scalar(value: SourceMaterialEnvelope['values'][string]) {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : undefined
}

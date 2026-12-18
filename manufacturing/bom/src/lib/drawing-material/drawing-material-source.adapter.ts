import { Injectable } from '@nestjs/common'
import type { SourceMaterialEnvelope } from '../material-ontology/contracts'
import type {
  DrawingBatchQuoteSnapshotCharacteristicV1,
  DrawingBatchQuoteSnapshotV1,
  DrawingNormalizedValue
} from './drawing-material.types'

@Injectable()
export class DrawingMaterialSourceAdapter {
  toEnvelopes(snapshot: DrawingBatchQuoteSnapshotV1): SourceMaterialEnvelope[] {
    return snapshot.materials.map((material) => {
      const values: SourceMaterialEnvelope['values'] = {
        material_no: material.materialNo,
        canonical_name: material.materialNo,
        primary_category: material.categoryCode,
        drawing_snapshot_id: snapshot.snapshotId,
        drawing_batch_id: snapshot.batchId,
        registry_version: material.registryVersion,
        source_document_ids: [...new Set(material.sourceDocumentIds)],
        source_run_ids: [...new Set(material.sourceRunIds)]
      }
      for (const characteristic of material.characteristics) {
        const sourceField = characteristic.componentPath
          ? `${characteristic.componentPath}.${characteristic.attributeCode}`
          : characteristic.attributeCode
        values[sourceField] = portableCharacteristicValue(characteristic)
        const unit = characteristicUnit(characteristic)
        if (unit) values[`${sourceField}__unit`] = unit
      }
      return {
        sourceObject: 'drawing_batch_snapshot',
        externalKey: material.materialNo,
        sourceRevision: `${snapshot.snapshotId}:${snapshot.batchRevision}`,
        values
      }
    })
  }
}

function portableCharacteristicValue(
  characteristic: DrawingBatchQuoteSnapshotCharacteristicV1
): SourceMaterialEnvelope['values'][string] {
  const value = characteristic.normalizedValue
  switch (value.kind) {
    case 'string': return value.value
    case 'number': return value.value
    case 'boolean': return value.value
    case 'enum': return value.code
    case 'dimension': return value.value
    case 'list': {
      const items = value.items.map(portableScalar).filter((item): item is string | number | boolean => item !== undefined)
      return items.length === value.items.length ? items : characteristic.displayValue
    }
    case 'tolerance': {
      if (value.nominal === undefined) return characteristic.displayValue
      return `${value.nominal} +${Math.abs(value.upper - value.nominal)}/-${Math.abs(value.nominal - value.lower)}`
    }
    case 'object': return characteristic.displayValue
  }
}

function portableScalar(value: DrawingNormalizedValue): string | number | boolean | undefined {
  if (value.kind === 'string' || value.kind === 'number' || value.kind === 'boolean') return value.value
  if (value.kind === 'enum') return value.code
  if (value.kind === 'dimension') return value.value
  return undefined
}

function characteristicUnit(characteristic: DrawingBatchQuoteSnapshotCharacteristicV1): string | undefined {
  if (characteristic.normalizedValue.kind === 'dimension') return characteristic.normalizedValue.unit
  if (characteristic.normalizedValue.kind === 'tolerance') return characteristic.normalizedValue.unit ?? characteristic.unit
  return characteristic.unit
}

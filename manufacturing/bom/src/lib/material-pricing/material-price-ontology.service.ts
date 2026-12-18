import { Injectable } from '@nestjs/common'
import type { BomMaterialMaster } from '../entities'
import type { MaterialNormalizedDraft, MaterialScope } from '../material-ontology/contracts'
import { MaterialCatalogService } from '../material-ontology/catalog/material-catalog.service'
import { CanonicalMaterialService, normalizeIdentifier } from '../material-ontology/master/canonical-material.service'

export type MaterialPriceOntologyRow = {
  materialNo: string
  description?: string
  specification?: string
  categoryCode?: string
  unit?: string
}

export type MaterialPriceOntologyResult = {
  canonicalByMaterialNo: Map<string, BomMaterialMaster>
  canonicalCreatedCount: number
  canonicalMappedCount: number
}

@Injectable()
export class MaterialPriceOntologyService {
  constructor(
    private readonly catalogService: MaterialCatalogService,
    private readonly canonicalMaterialService: CanonicalMaterialService
  ) {}

  async ensureCanonicalMaterials(
    scope: MaterialScope,
    rows: MaterialPriceOntologyRow[]
  ): Promise<MaterialPriceOntologyResult> {
    await this.catalogService.ensureBaseline(scope)
    const uniqueRows = [...new Map(rows.flatMap((row) => {
      const key = normalizeIdentifier(row.materialNo)
      return key ? [[key, row] as const] : []
    })).entries()]
    const existing = await this.canonicalMaterialService.resolveExactMany(scope, uniqueRows.map(([, row]) => row.materialNo))
    const canonicalByMaterialNo = new Map(existing)
    let canonicalCreatedCount = 0
    for (let offset = 0; offset < uniqueRows.length; offset += 10) {
      const chunk = uniqueRows.slice(offset, offset + 10).filter(([key]) => canonicalByMaterialNo.has(key))
      const refreshed = await Promise.all(chunk.map(async ([key, row]) => {
        const material = canonicalByMaterialNo.get(key)
        const profile = await this.canonicalMaterialService.publishDraft(scope, toCanonicalDraft(row), material?.id)
        return [key, profile.material] as const
      }))
      refreshed.forEach(([key, material]) => canonicalByMaterialNo.set(key, material))
    }
    const missing = uniqueRows.filter(([key]) => !canonicalByMaterialNo.has(key))
    for (let offset = 0; offset < missing.length; offset += 10) {
      const chunk = missing.slice(offset, offset + 10)
      const created = await Promise.all(chunk.map(async ([key, row]) => {
        try {
          const profile = await this.canonicalMaterialService.publishDraft(scope, toCanonicalDraft(row))
          return [key, profile.material] as const
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          throw new Error(`Unable to publish canonical material ${row.materialNo}: ${message}`)
        }
      }))
      created.forEach(([key, material]) => canonicalByMaterialNo.set(key, material))
      canonicalCreatedCount += created.length
    }
    return {
      canonicalByMaterialNo,
      canonicalCreatedCount,
      canonicalMappedCount: canonicalByMaterialNo.size
    }
  }
}

function toCanonicalDraft(row: MaterialPriceOntologyRow): MaterialNormalizedDraft {
  const description = row.description?.trim() || row.materialNo.trim()
  return {
    canonicalName: description,
    materialNo: row.materialNo.trim(),
    specification: row.specification?.trim() || undefined,
    primaryCategoryCode: row.categoryCode?.trim() || undefined,
    baseUnitCode: row.unit?.trim() || undefined,
    identifiers: [{ type: 'material_no', value: row.materialNo.trim(), primary: true }]
  }
}

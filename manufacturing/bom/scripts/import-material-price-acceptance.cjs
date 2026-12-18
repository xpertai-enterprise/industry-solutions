#!/usr/bin/env node

require('reflect-metadata')

const { readFile } = require('node:fs/promises')
const { basename, resolve } = require('node:path')
const { Module } = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { TypeOrmModule, getRepositoryToken } = require('@nestjs/typeorm')
const {
  BomDrawingMaterialModule
} = require('../dist/lib/drawing-material/drawing-material.module.js')
const {
  DrawingMaterialPricingService,
  parseMaterialPriceWorkbook
} = require('../dist/lib/drawing-material/drawing-material-pricing.service.js')
const {
  MaterialPriceOntologyService
} = require('../dist/lib/material-pricing/material-price-ontology.service.js')
const {
  MaterialPriceCondition
} = require('../dist/lib/material-pricing/material-pricing.entities.js')

const DEFAULT_FILE = resolve(__dirname, '../test/物料/物料价格导入-客户测试数据.xlsx')

function requireEnv(name, fallback) {
  const value = process.env[name]?.trim() || fallback
  if (!value) throw new Error(`${name} is required`)
  return value
}

class MaterialPriceAcceptanceRootModule {}

Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST?.trim() || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      username: process.env.DB_USER?.trim() || 'postgres',
      password: requireEnv('DB_PASS'),
      database: process.env.DB_NAME?.trim() || 'ocap',
      autoLoadEntities: true,
      synchronize: false,
      migrationsRun: false,
      logging: false
    }),
    BomDrawingMaterialModule
  ]
})(MaterialPriceAcceptanceRootModule)

async function main() {
  const refreshCanonicalOnly = process.argv.includes('--refresh-canonical-only')
  const fileArgument = process.argv.slice(2).find((argument) => !argument.startsWith('--'))
  const filePath = resolve(fileArgument || DEFAULT_FILE)
  const scope = {
    tenantId: requireEnv('BOM_ACCEPTANCE_TENANT_ID'),
    organizationId: requireEnv('BOM_ACCEPTANCE_ORGANIZATION_ID'),
    userId: requireEnv('BOM_ACCEPTANCE_USER_ID')
  }
  const app = await NestFactory.createApplicationContext(MaterialPriceAcceptanceRootModule, {
    logger: ['error', 'warn']
  })
  try {
    const buffer = await readFile(filePath)
    if (refreshCanonicalOnly) {
      const rows = parseMaterialPriceWorkbook(buffer, 'CNY')
      const ontologyService = app.get(MaterialPriceOntologyService)
      const result = await ontologyService.ensureCanonicalMaterials(scope, rows)
      const priceEntryRepository = app.get(getRepositoryToken(MaterialPriceCondition))
      const acceptancePriceListId = process.env.BOM_ACCEPTANCE_PRICE_LIST_ID?.trim()
        || 'a196abe9-ef1d-442d-9a96-3c58d1565d9b'
      const priceEntries = await priceEntryRepository.find({
        where: {
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          priceListId: acceptancePriceListId
        }
      })
      let priceEntryCategoryUpdatedCount = 0
      for (const entry of priceEntries) {
        const key = String(entry.materialNo ?? '').trim().toUpperCase().replace(/[\s_\-./]+/g, '')
        const canonical = result.canonicalByMaterialNo.get(key)
        if (!canonical?.primaryCategoryCode || entry.categoryCode === canonical.primaryCategoryCode) continue
        entry.categoryCode = canonical.primaryCategoryCode
        priceEntryCategoryUpdatedCount += 1
      }
      if (priceEntryCategoryUpdatedCount) await priceEntryRepository.save(priceEntries)
      process.stdout.write(`${JSON.stringify({
        filePath,
        mode: 'refresh-canonical-only',
        canonicalCreatedCount: result.canonicalCreatedCount,
        canonicalMappedCount: result.canonicalMappedCount,
        priceEntryCategoryUpdatedCount
      }, null, 2)}\n`)
      return
    }
    const service = app.get(DrawingMaterialPricingService)
    const result = await service.importPriceWorkbook(
      scope,
      { buffer, originalname: basename(filePath) },
      { name: `客户物料价格本体验收 ${new Date().toISOString().slice(0, 10)}`, currency: 'CNY' }
    )
    process.stdout.write(`${JSON.stringify({ filePath, ...result }, null, 2)}\n`)
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

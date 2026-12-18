#!/usr/bin/env node

require('reflect-metadata')

const { randomUUID } = require('node:crypto')
const { Module } = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { TypeOrmModule } = require('@nestjs/typeorm')
const {
  BomDrawingMaterialModule
} = require('../dist/lib/drawing-material/drawing-material.module.js')
const {
  DrawingMaterialPricingService
} = require('../dist/lib/drawing-material/drawing-material-pricing.service.js')
const {
  MaterialMatchEngineService
} = require('../dist/lib/material-ontology/matching/material-match-engine.service.js')
const {
  MatchDecisionService
} = require('../dist/lib/material-ontology/matching/match-decision.service.js')
const {
  QuotationPriceMatchService
} = require('../dist/lib/material-ontology/pricing/quotation-price-match.service.js')
const {
  MaterialGovernanceQueryService
} = require('../dist/lib/material-ontology/governance/material-governance-query.service.js')

function requireEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is required`)
  return value
}

function assert(condition, message) {
  if (!condition) throw new Error(`Acceptance assertion failed: ${message}`)
}

class MaterialPriceMatchingAcceptanceRootModule {}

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
})(MaterialPriceMatchingAcceptanceRootModule)

async function main() {
  const scope = {
    tenantId: requireEnv('BOM_ACCEPTANCE_TENANT_ID'),
    organizationId: requireEnv('BOM_ACCEPTANCE_ORGANIZATION_ID'),
    userId: requireEnv('BOM_ACCEPTANCE_USER_ID')
  }
  const app = await NestFactory.createApplicationContext(MaterialPriceMatchingAcceptanceRootModule, {
    logger: ['error', 'warn']
  })
  try {
    const pricing = app.get(DrawingMaterialPricingService)
    const priceMatch = app.get(QuotationPriceMatchService)
    const matchEngine = app.get(MaterialMatchEngineService)
    const decisions = app.get(MatchDecisionService)
    const governance = app.get(MaterialGovernanceQueryService)

    const priceLists = await pricing.listPriceLists(scope, {
      search: '客户物料价格本体验收 2026-08-01',
      pageSize: 20
    })
    const acceptanceList = priceLists.items.find((item) => item.id === 'a196abe9-ef1d-442d-9a96-3c58d1565d9b')
    assert(acceptanceList?.entryCount === 179, 'the acceptance price list must contain 179 entries')

    const exactLine = {
      id: randomUUID(),
      materialNo: 'STest0000017',
      description: '控制板组件_ZWF278D57A-VER1',
      quantity: 1,
      unit: 'PC'
    }
    const exact = (await priceMatch.resolveLines(scope, [exactLine], { currency: 'CNY' })).get(exactLine.id)
    assert(exact?.pricingStatus === 'priced_exact', 'STest0000017 must resolve as an exact material')
    assert(exact?.unitPrice === 1900, 'STest0000017 must resolve to CNY 1900')

    const similarLine = {
      id: randomUUID(),
      materialNo: 'SIM-ZWF278D57B',
      description: '控制板组件_ZWF278D57B-VER1',
      quantity: 1,
      unit: 'PC'
    }
    const match = await matchEngine.match(scope, {
      purpose: 'price_estimation',
      normalizedDraft: {
        canonicalName: similarLine.description,
        materialNo: similarLine.materialNo,
        baseUnitCode: similarLine.unit
      },
      quantity: similarLine.quantity,
      unitCode: similarLine.unit,
      currency: 'CNY',
      pricingDate: new Date().toISOString().slice(0, 10),
      topK: 5,
      technicalBomLineId: similarLine.id
    })
    assert(match.status === 'review_required', 'the unknown board variant must require analogy review')
    const candidate = match.candidates.find((item) => item.materialNo === 'STest0000017')
      ?? match.candidates[0]
    assert(candidate, 'the unknown board variant must recall at least one candidate')
    assert(candidate.score >= 0.7, 'the candidate must meet the analogy review threshold')

    const pending = (await priceMatch.resolveLines(scope, [similarLine], { currency: 'CNY' })).get(similarLine.id)
    assert(pending?.pricingStatus === 'estimated_pending', 'unconfirmed analogy must remain estimated_pending')
    assert(pending?.unitPrice == null, 'unconfirmed analogy must not expose a lockable unit price')

    const workbench = await governance.getWorkbench(scope)
    const review = workbench.matchReviews.find((item) => item.run.id === match.runId)
    const reviewCandidate = review?.candidates.find((item) => item.candidateMaterialId === candidate.candidateMaterialId)
    const price = reviewCandidate?.priceConditions.find((item) => item.currency === 'CNY')
    assert(review?.run.revision, 'the match run revision must be available for optimistic locking')
    assert(price?.id, 'the recalled candidate must have an active CNY price condition')

    const matchedAttributeCodes = candidate.differences
      .filter((item) => item.result === 'match')
      .map((item) => item.attributeCode)
    const conflictingAttributeCodes = candidate.differences
      .filter((item) => item.result === 'conflict')
      .map((item) => item.attributeCode)
    const missingCriticalAttributeCodes = candidate.differences
      .filter((item) => item.result.startsWith('missing'))
      .map((item) => item.attributeCode)
    await decisions.submitAgentJudgement(scope, match.runId, review.run.revision, {
      candidateMaterialId: candidate.candidateMaterialId,
      relationType: 'quote_analog',
      confidence: Math.min(0.99, Math.max(0.7, candidate.score)),
      matchedAttributeCodes,
      conflictingAttributeCodes,
      missingCriticalAttributeCodes,
      rationale: '标准化分类相同，型号仅末位变体不同，可作为人工确认的报价类比物料。'
    })
    const confirmedDecision = await decisions.confirmPriceAnalogy(scope, {
      matchRunId: match.runId,
      candidateMaterialId: candidate.candidateMaterialId,
      priceConditionId: price.id,
      baseRevision: review.run.revision,
      adjustmentRate: 0,
      comment: '物料本体快速报价验收：同类控制板近似型号，确认按参考价估算。'
    })
    const confirmed = (await priceMatch.resolveLines(scope, [similarLine], { currency: 'CNY' })).get(similarLine.id)
    assert(confirmed?.pricingStatus === 'estimated_confirmed', 'confirmed analogy must become estimated_confirmed')
    assert(confirmed?.unitPrice === confirmedDecision.finalUnitPrice, 'confirmed unit price must equal the audited decision price')
    assert(confirmed?.unitPrice === price.unitPrice, 'zero adjustment must preserve the source unit price')

    process.stdout.write(`${JSON.stringify({
      priceList: acceptanceList,
      exact: {
        materialNo: exactLine.materialNo,
        pricingStatus: exact.pricingStatus,
        canonicalMaterialId: exact.canonicalMaterialId,
        priceConditionId: exact.priceConditionId,
        unitPrice: exact.unitPrice,
        currency: 'CNY'
      },
      analogy: {
        queryMaterialNo: similarLine.materialNo,
        matchRunId: match.runId,
        candidateMaterialNo: candidate.materialNo,
        candidateName: candidate.canonicalName,
        score: candidate.score,
        pendingStatus: pending.pricingStatus,
        confirmedStatus: confirmed.pricingStatus,
        relationType: confirmed.matchRelationType,
        sourceUnitPrice: confirmed.sourceUnitPrice,
        adjustmentRate: confirmed.adjustmentRate,
        finalUnitPrice: confirmed.unitPrice,
        matchDecisionId: confirmed.matchDecisionId
      }
    }, null, 2)}\n`)
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

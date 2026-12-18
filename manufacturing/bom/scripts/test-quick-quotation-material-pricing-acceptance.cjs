#!/usr/bin/env node

require('reflect-metadata')

const { randomUUID } = require('node:crypto')
const { Module } = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { TypeOrmModule } = require('@nestjs/typeorm')
const { DataSource } = require('typeorm')
const {
  BomQuickQuotationModule
} = require('../dist/lib/quick-quotation/quick-quotation.module.js')
const {
  QuickQuotationProject,
  QuickQuoteTechnicalBomRevision,
  QuickQuoteTechnicalBomLine
} = require('../dist/lib/quick-quotation/quick-quotation.entities.js')
const {
  QuickQuotationCostingService
} = require('../dist/lib/quick-quotation/quick-quotation-costing.service.js')
const {
  BomWorkOrder,
  BomChangeDetail
} = require('../dist/lib/entities/index.js')
const {
  QuickQuotePriceReviewService
} = require('../dist/lib/quick-quotation/quick-quote-price-review.service.js')

function requireEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is required`)
  return value
}

function assert(condition, message) {
  if (!condition) throw new Error(`Acceptance assertion failed: ${message}`)
}

class QuickQuotationMaterialPricingAcceptanceRootModule {}

Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: process.env.DB_HOST?.trim() || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      username: process.env.DB_USER?.trim() || 'postgres',
      password: requireEnv('DB_PASS'),
      database: process.env.DB_NAME?.trim() || 'ocap',
      entities: [BomWorkOrder, BomChangeDetail],
      autoLoadEntities: true,
      synchronize: false,
      migrationsRun: false,
      logging: false
    }),
    BomQuickQuotationModule
  ]
})(QuickQuotationMaterialPricingAcceptanceRootModule)

async function main() {
  const scope = {
    tenantId: requireEnv('BOM_ACCEPTANCE_TENANT_ID'),
    organizationId: requireEnv('BOM_ACCEPTANCE_ORGANIZATION_ID'),
    userId: requireEnv('BOM_ACCEPTANCE_USER_ID')
  }
  const app = await NestFactory.createApplicationContext(QuickQuotationMaterialPricingAcceptanceRootModule, {
    logger: ['error', 'warn']
  })
  try {
    const dataSource = app.get(DataSource)
    const projectRepository = dataSource.getRepository(QuickQuotationProject)
    const revisionRepository = dataSource.getRepository(QuickQuoteTechnicalBomRevision)
    const lineRepository = dataSource.getRepository(QuickQuoteTechnicalBomLine)
    const costing = app.get(QuickQuotationCostingService)
    const priceReview = app.get(QuickQuotePriceReviewService)

    const referenceProject = await projectRepository.findOne({
      where: { tenantId: scope.tenantId, organizationId: scope.organizationId },
      order: { updatedAt: 'DESC' }
    })
    assert(referenceProject, 'an existing quick-quotation Super BOM context is required')

    const projectId = randomUUID()
    const technicalRevisionId = randomUUID()
    const exactLineId = randomUUID()
    const similarLineId = randomUUID()
    await projectRepository.save(projectRepository.create({
      id: projectId,
      ...scope,
      createdById: scope.userId,
      projectNo: `QQ-ONTOLOGY-${projectId.slice(0, 8).toUpperCase()}`,
      name: `物料本体价格匹配验收 ${new Date().toISOString().slice(0, 10)}`,
      customerName: '物料本体自动化验收',
      familyId: referenceProject.familyId,
      superBomVersionId: referenceProject.superBomVersionId,
      status: 'technical_locked',
      quantity: 1,
      currentTechnicalRevisionId: technicalRevisionId,
      revision: 1
    }))
    await revisionRepository.save(revisionRepository.create({
      id: technicalRevisionId,
      ...scope,
      createdById: scope.userId,
      projectId,
      revisionNo: 1,
      status: 'locked',
      sourceSuperBomVersionId: referenceProject.superBomVersionId,
      sourcePbomRootId: randomUUID(),
      sourcePbomMatchRunId: randomUUID(),
      sourcePbomMatchId: randomUUID(),
      sourcePbomCandidateKey: 'material-ontology-acceptance',
      structureSnapshot: { nodes: [] },
      factSnapshot: [],
      componentContextSnapshot: {},
      validationIssues: [],
      lineCount: 2,
      lockedById: scope.userId,
      lockedAt: new Date()
    }))
    await lineRepository.save([
      lineRepository.create({
        id: exactLineId,
        ...scope,
        createdById: scope.userId,
        revisionId: technicalRevisionId,
        lineKey: 'exact_control_board',
        nodeType: 'material',
        materialNo: 'STest0000017',
        description: '控制板组件_ZWF278D57A-VER1',
        quantity: 1,
        unit: 'PC',
        position: 0,
        level: 0,
        status: 'active',
        sourceType: 'manual',
        sourceReferences: ['material-ontology-acceptance'],
        projectionEvidence: ['acceptance-test'],
        ruleTrace: [],
        revision: 1
      }),
      lineRepository.create({
        id: similarLineId,
        ...scope,
        createdById: scope.userId,
        revisionId: technicalRevisionId,
        lineKey: 'similar_control_board',
        nodeType: 'material',
        materialNo: 'SIM-ZWF278D57B',
        description: '控制板组件_ZWF278D57B-VER1',
        quantity: 1,
        unit: 'PC',
        position: 1,
        level: 0,
        status: 'active',
        sourceType: 'manual',
        sourceReferences: ['material-ontology-acceptance'],
        projectionEvidence: ['acceptance-test'],
        ruleTrace: [],
        revision: 1
      })
    ])

    const pendingPreview = await costing.previewCostingRevision(scope, projectId)
    const pendingExact = pendingPreview.lines.find((line) => line.technicalBomLineId === exactLineId)
    const pendingSimilar = pendingPreview.lines.find((line) => line.technicalBomLineId === similarLineId)
    assert(pendingExact?.pricingStatus === 'priced_exact' && pendingExact.effectiveUnitPrice === 1900,
      'the exact technical BOM line must price at CNY 1900')
    assert(pendingSimilar?.pricingStatus === 'estimated_pending' && pendingSimilar.effectiveUnitPrice == null,
      'the similar technical BOM line must stay non-lockable before confirmation')
    assert(pendingPreview.summary.unpricedLineCount === 1 && pendingPreview.summary.estimatedPendingLineCount === 1,
      'pending analogy must count as an unpriced costing line')

    const pendingCosting = await costing.createCostingRevision(scope, projectId)
    let pendingLockError
    try {
      await costing.lockCostingRevision(scope, pendingCosting.id)
    } catch (error) {
      pendingLockError = error instanceof Error ? error.message : String(error)
    }
    assert(pendingCosting.status === 'draft', 'pending analogy must create only a draft costing revision')
    assert(pendingLockError?.includes('validated'), 'pending analogy must prevent costing lock')

    const reviews = await priceReview.listProjectReviews(scope, projectId)
    const review = reviews.find((item) => item.run.technicalBomLineId === similarLineId)
    const candidate = review?.candidates.find((item) => item.materialNo === 'STest0000017')
      ?? review?.candidates[0]
    assert(review && candidate, 'quick costing must create a reviewable similar-material match run')
    assert(candidate.score >= 0.7, 'quick costing candidate must meet the analogy review threshold')
    const price = candidate.priceConditions.find((item) => item.currency === 'CNY')
    assert(price?.id, 'quick costing candidate must expose an active CNY price condition')
    const matchedAttributeCodes = candidate.differences
      .filter((item) => item.result === 'match')
      .map((item) => item.attributeCode)
    const conflictingAttributeCodes = candidate.differences
      .filter((item) => item.result === 'conflict')
      .map((item) => item.attributeCode)
    const missingCriticalAttributeCodes = candidate.differences
      .filter((item) => item.result.startsWith('missing'))
      .map((item) => item.attributeCode)
    await priceReview.submitAgentJudgement(scope, projectId, review.run.id, review.run.revision, {
      candidateMaterialId: candidate.candidateMaterialId,
      relationType: 'quote_analog',
      confidence: Math.min(0.99, Math.max(0.7, candidate.score)),
      matchedAttributeCodes,
      conflictingAttributeCodes,
      missingCriticalAttributeCodes,
      rationale: '快速报价验收：标准化类别一致且型号仅末位变体不同，建议作为报价类比。'
    })
    await priceReview.confirmPriceAnalogy(scope, {
      matchRunId: review.run.id,
      candidateMaterialId: candidate.candidateMaterialId,
      priceConditionId: price.id,
      baseRevision: review.run.revision,
      adjustmentRate: 0,
      comment: '快速报价流程验收：人工确认控制板近似型号参考价。'
    })

    const confirmedPreview = await costing.previewCostingRevision(scope, projectId)
    const confirmedExact = confirmedPreview.lines.find((line) => line.technicalBomLineId === exactLineId)
    const confirmedSimilar = confirmedPreview.lines.find((line) => line.technicalBomLineId === similarLineId)
    assert(confirmedExact?.pricingStatus === 'priced_exact' && confirmedExact.effectiveUnitPrice === 1900,
      'the exact line must remain priced_exact after analogy confirmation')
    assert(confirmedSimilar?.pricingStatus === 'estimated_confirmed' && confirmedSimilar.effectiveUnitPrice === 1900,
      'the confirmed analogy must become a CNY 1900 costing line')
    assert(confirmedPreview.summary.unpricedLineCount === 0 && confirmedPreview.summary.estimatedConfirmedLineCount === 1,
      'confirmed analogy must clear the costing lock gate and stay explicitly marked')

    const confirmedCosting = await costing.createCostingRevision(scope, projectId)
    assert(confirmedCosting.status === 'validated', 'fully priced costing must validate')
    const lockedCosting = await costing.lockCostingRevision(scope, confirmedCosting.id)
    assert(lockedCosting.status === 'locked', 'confirmed costing revision must lock successfully')
    const lockedSimilar = lockedCosting.lines.find((line) => line.technicalBomLineId === similarLineId)
    assert(lockedSimilar?.pricingStatus === 'estimated_confirmed', 'locked cost must retain the analogy marker')
    assert(lockedSimilar?.matchDecisionId, 'locked analogy cost must retain its audited decision id')

    process.stdout.write(`${JSON.stringify({
      project: {
        id: projectId,
        projectNo: `QQ-ONTOLOGY-${projectId.slice(0, 8).toUpperCase()}`,
        name: `物料本体价格匹配验收 ${new Date().toISOString().slice(0, 10)}`,
        technicalBomRevisionId: technicalRevisionId
      },
      beforeConfirmation: {
        exact: {
          materialNo: pendingExact.materialNo,
          pricingStatus: pendingExact.pricingStatus,
          unitPrice: pendingExact.effectiveUnitPrice
        },
        similar: {
          materialNo: pendingSimilar.materialNo,
          pricingStatus: pendingSimilar.pricingStatus,
          unitPrice: pendingSimilar.effectiveUnitPrice
        },
        costingStatus: pendingCosting.status,
        lockRejectedWith: pendingLockError
      },
      afterConfirmation: {
        exact: {
          pricingStatus: confirmedExact.pricingStatus,
          unitPrice: confirmedExact.effectiveUnitPrice
        },
        similar: {
          candidateMaterialNo: candidate.materialNo,
          score: candidate.score,
          pricingStatus: confirmedSimilar.pricingStatus,
          unitPrice: confirmedSimilar.effectiveUnitPrice,
          relationType: confirmedSimilar.matchRelationType,
          matchDecisionId: confirmedSimilar.matchDecisionId
        },
        materialCost: confirmedPreview.summary.materialCost,
        costingRevisionId: lockedCosting.id,
        costingStatus: lockedCosting.status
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

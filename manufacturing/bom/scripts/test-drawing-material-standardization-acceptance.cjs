#!/usr/bin/env node

require('reflect-metadata')

const { createHash, randomUUID } = require('node:crypto')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { Module } = require('@nestjs/common')
const { NestFactory } = require('@nestjs/core')
const { TypeOrmModule } = require('@nestjs/typeorm')
const { DataSource } = require('typeorm')
const {
  BomDrawingMaterialModule,
  DrawingSourceDocument,
  DrawingExtractionRun,
  DrawingAttributeObservation,
  DrawingMaterialCharacteristic,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingBatchSnapshot,
  DrawingStandardizationCase,
  DrawingStandardizationOrchestratorService
} = require('../dist/lib/drawing-material/drawing-material.module.js')
const {
  MaterialImportService
} = require('../dist/lib/material-ontology/ingestion/material-import.service.js')
const {
  MaterialFieldMappingProposalEntity,
  SourceMaterialRecord,
  MaterialIdentifier,
  MaterialIdentityDecision
} = require('../dist/lib/material-ontology/entities/material-master.entities.js')
const {
  MaterialOutboxEvent
} = require('../dist/lib/material-ontology/entities/material-matching.entities.js')
const {
  MaterialPriceCondition
} = require('../dist/lib/material-pricing/material-pricing.entities.js')
const {
  BomMaterialMaster
} = require('../dist/lib/entities/bom-material-master.entity.js')
const {
  BomWorkOrder,
  BomChangeDetail
} = require('../dist/lib/entities/index.js')

const REPO_ROOT = '/Users/xpertai/Pro/solutions/manufacturing/bom'
const SOURCE_IMAGE = `${REPO_ROOT}/test/案例图/20260720143351.jpg`
const STATE_FILE = `${REPO_ROOT}/outputs/manual/drawing-standardization-acceptance-state.json`
const MATERIAL_NO = 'STest0000017'

function requireEnv(name) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is required`)
  return value
}

function assert(condition, message) {
  if (!condition) throw new Error(`Acceptance assertion failed: ${message}`)
}

class DrawingStandardizationAcceptanceRootModule {}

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
    BomDrawingMaterialModule
  ]
})(DrawingStandardizationAcceptanceRootModule)

function scopeEntity(scope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId, createdById: scope.userId }
}

function loadState() {
  if (!existsSync(STATE_FILE)) throw new Error(`Acceptance state is missing: ${STATE_FILE}; run create first`)
  return JSON.parse(readFileSync(STATE_FILE, 'utf8'))
}

function saveState(state) {
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`)
}

async function createFixture(dataSource, scope) {
  assert(existsSync(SOURCE_IMAGE), `source drawing is required: ${SOURCE_IMAGE}`)
  const sourceBytes = readFileSync(SOURCE_IMAGE)
  const suffix = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
  const documentId = randomUUID()
  const runId = randomUUID()
  const observationIds = [randomUUID(), randomUUID(), randomUUID()]
  const characteristicIds = [randomUUID(), randomUUID(), randomUUID()]
  const batchId = randomUUID()
  const snapshotId = randomUUID()
  const fileName = `物料标准化验收-${suffix}-${MATERIAL_NO}.jpg`
  const scoped = scopeEntity(scope)

  const documentRepository = dataSource.getRepository(DrawingSourceDocument)
  const runRepository = dataSource.getRepository(DrawingExtractionRun)
  const observationRepository = dataSource.getRepository(DrawingAttributeObservation)
  const characteristicRepository = dataSource.getRepository(DrawingMaterialCharacteristic)
  const batchRepository = dataSource.getRepository(DrawingRecognitionBatch)
  const batchItemRepository = dataSource.getRepository(DrawingRecognitionBatchItem)
  const snapshotRepository = dataSource.getRepository(DrawingBatchSnapshot)

  await documentRepository.save(documentRepository.create({
    id: documentId,
    ...scoped,
    fileName,
    mimeType: 'image/jpeg',
    fileSize: sourceBytes.length,
    sha256: createHash('sha256').update(sourceBytes).digest('hex'),
    format: 'image',
    fileRef: {
      source: 'platform.workspace.files',
      filePath: `test/案例图/${fileName}`,
      workspacePath: SOURCE_IMAGE,
      name: fileName,
      size: sourceBytes.length,
      sha256: createHash('sha256').update(sourceBytes).digest('hex')
    },
    materialNo: MATERIAL_NO,
    latestRunId: runId,
    status: 'validated',
    similarityIndexStatus: 'not_indexed'
  }))
  await runRepository.save(runRepository.create({
    id: runId,
    ...scoped,
    documentId,
    sequence: 1,
    current: true,
    status: 'validated',
    categoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
    classificationConfidence: 0.99,
    classificationCandidates: [{ categoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD', confidence: 0.99 }],
    classificationEvidenceText: '控制板组件_ZWF278D57A-VER1；物料号 STest0000017',
    classificationEvidenceLocator: { page: 1, region: 'title_block', bbox: [0.62, 0.72, 0.98, 0.98] },
    pageOrientations: { '1': { rotation: 0, confidence: 1, source: 'human' } },
    cropInspections: {},
    registryVersion: '1.0.0',
    observationCount: 3,
    characteristicCount: 3,
    issueCount: 0,
    startedAt: new Date(),
    completedAt: new Date()
  }))

  const observations = [
    ['canonical_name', '物料名称', '控制板组件_ZWF278D57A-VER1'],
    ['model', '型号', 'ZWF278D57A-VER1'],
    ['drawing_number', '图号', 'ZWF278D57A']
  ].map(([attributeCode, rawAttributeName, rawValue], index) => observationRepository.create({
    id: observationIds[index],
    ...scoped,
    documentId,
    runId,
    rawAttributeName,
    rawValue,
    evidenceText: `${rawAttributeName}: ${rawValue}`,
    attributeCode,
    occurrenceIndex: 1,
    region: 'title_block',
    method: 'human',
    confidence: 0.99,
    polarity: 'positive',
    page: 1,
    locator: { page: 1, region: 'title_block', bbox: [0.62, 0.72 + index * 0.04, 0.98, 0.76 + index * 0.04] },
    mappingStatus: 'exact'
  }))
  await observationRepository.save(observations)

  const characteristics = observations.map((observation, index) => characteristicRepository.create({
    id: characteristicIds[index],
    ...scoped,
    documentId,
    runId,
    materialNo: MATERIAL_NO,
    categoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
    registryVersion: '1.0.0',
    attributeCode: observation.attributeCode,
    normalizedValue: { kind: 'string', value: observation.rawValue },
    displayValue: observation.rawValue,
    status: 'confirmed',
    confidence: 0.99,
    origin: 'human',
    sourceObservationIds: [observation.id],
    reviewedById: scope.userId,
    reviewedAt: new Date(),
    reviewComment: '端到端验收确认'
  }))
  await characteristicRepository.save(characteristics)

  const snapshotPayload = {
    schemaVersion: 1,
    snapshotId,
    batchId,
    batchRevision: 1,
    batchName: `图纸物料标准化验收 ${suffix}`,
    confirmedAt: new Date().toISOString(),
    materials: [{
      materialNo: MATERIAL_NO,
      categoryCode: 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD',
      registryVersion: '1.0.0',
      sourceDocumentIds: [documentId],
      sourceRunIds: [runId],
      characteristics: characteristics.map((item) => ({
        attributeCode: item.attributeCode,
        displayValue: item.displayValue,
        normalizedValue: item.normalizedValue,
        sourceCharacteristicIds: [item.id],
        sourceObservationIds: [...item.sourceObservationIds]
      }))
    }]
  }
  const contentHash = createHash('sha256').update(JSON.stringify(snapshotPayload)).digest('hex')
  await snapshotRepository.save(snapshotRepository.create({
    id: snapshotId,
    ...scoped,
    batchId,
    batchRevision: 1,
    schemaVersion: 1,
    contentHash,
    payload: snapshotPayload
  }))
  await batchRepository.save(batchRepository.create({
    id: batchId,
    ...scoped,
    name: snapshotPayload.batchName,
    batchRevision: 1,
    status: 'sealed',
    revision: 1,
    snapshotId,
    sealedById: scope.userId,
    sealedAt: new Date()
  }))
  await batchItemRepository.save(batchItemRepository.create({
    ...scoped,
    batchId,
    documentId,
    trackedRunId: runId
  }))

  const state = {
    createdAt: new Date().toISOString(),
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    materialNo: MATERIAL_NO,
    sourceImage: SOURCE_IMAGE,
    documentId,
    runId,
    observationIds,
    characteristicIds,
    batchId,
    snapshotId,
    stage: 'drawing_confirmed_and_batch_sealed'
  }
  saveState(state)
  return state
}

async function submitStandardization(app, state, scope) {
  const service = app.get(DrawingStandardizationOrchestratorService)
  const result = await service.submit(scope, state.batchId)
  const next = {
    ...state,
    standardizationCaseId: result.id,
    importBatchId: result.importBatchId,
    sourceRecordIds: result.sourceRecordIds,
    stage: result.status
  }
  saveState(next)
  return next
}

async function approveStandardization(app, dataSource, state, scope) {
  const importService = app.get(MaterialImportService)
  const masterRepository = dataSource.getRepository(BomMaterialMaster)
  const sourceRepository = dataSource.getRepository(SourceMaterialRecord)
  const proposalRepository = dataSource.getRepository(MaterialFieldMappingProposalEntity)
  const caseRepository = dataSource.getRepository(DrawingStandardizationCase)
  const canonical = await masterRepository.findOne({
    where: {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      materialNo: MATERIAL_NO,
      isStandard: true
    },
    order: { updatedAt: 'DESC' }
  })
  assert(canonical?.id, `canonical material ${MATERIAL_NO} is required from the imported price workbook`)
  const approvedRecordIds = []
  for (const sourceRecordId of state.sourceRecordIds || []) {
    let record = await sourceRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: sourceRecordId } })
    assert(record, `source record ${sourceRecordId} is required`)
    const proposals = await proposalRepository.find({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, sourceRecordId } })
    const resolvable = proposals.filter((item) => item.status === 'review_required' && item.targetKind !== 'ignore')
    if (resolvable.length) {
      record = await importService.resolveFieldMappings(scope, sourceRecordId, record.revision, resolvable.map((item) => ({ sourceField: item.sourceField, accept: true })))
    }
    if (record.mappingStatus !== 'mapped') {
      record = await importService.approveSourceRecord(scope, sourceRecordId, {
        baseRevision: record.revision,
        canonicalMaterialId: canonical.id
      })
    }
    assert(record.materialMasterId === canonical.id,
      `source record ${sourceRecordId} must merge into the existing canonical material ${canonical.id}`)
    approvedRecordIds.push(record.id)
  }
  const standardizationCase = await caseRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: state.standardizationCaseId } })
  assert(standardizationCase, 'drawing standardization case is required')
  standardizationCase.status = 'standardized'
  standardizationCase.revision += 1
  await caseRepository.save(standardizationCase)
  const next = {
    ...state,
    canonicalMaterialId: canonical.id,
    approvedRecordIds,
    stage: 'standardized'
  }
  saveState(next)
  return next
}

async function repairAcceptanceIdentity(dataSource, state, scope) {
  const priceCondition = await dataSource.getRepository(MaterialPriceCondition).findOne({
    where: {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      materialNo: MATERIAL_NO,
      mappingStatus: 'mapped',
      status: 'active'
    },
    order: { updatedAt: 'ASC' }
  })
  assert(priceCondition?.materialMasterId, `mapped price condition for ${MATERIAL_NO} is required`)
  const sourceRecordId = state.sourceRecordIds?.[0]
  assert(sourceRecordId, 'acceptance source record is required')
  const result = await dataSource.transaction(async (manager) => {
    const sourceRepository = manager.getRepository(SourceMaterialRecord)
    const masterRepository = manager.getRepository(BomMaterialMaster)
    const identifierRepository = manager.getRepository(MaterialIdentifier)
    const identityRepository = manager.getRepository(MaterialIdentityDecision)
    const outboxRepository = manager.getRepository(MaterialOutboxEvent)
    const caseRepository = manager.getRepository(DrawingStandardizationCase)
    const source = await sourceRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: sourceRecordId } })
    const target = await masterRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: priceCondition.materialMasterId } })
    assert(source && target, 'source record and price-linked canonical material are required')
    const accidentalMaterialId = source.materialMasterId
    if (accidentalMaterialId && accidentalMaterialId !== target.id) {
      const accidental = await masterRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: accidentalMaterialId } })
      if (accidental) {
        accidental.isStandard = false
        accidental.status = 'inactive'
        accidental.governanceStatus = 'retired'
        accidental.materialNo = `${MATERIAL_NO}#RETIRED-${accidentalMaterialId.slice(0, 8)}`
        accidental.canonicalRevision = (accidental.canonicalRevision ?? 1) + 1
        await masterRepository.save(accidental)
        const identifiers = await identifierRepository.find({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, materialMasterId: accidentalMaterialId } })
        for (const identifier of identifiers) identifier.status = 'rejected'
        if (identifiers.length) await identifierRepository.save(identifiers)
        const accidentalOutbox = await outboxRepository.find({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, aggregateId: accidentalMaterialId, status: 'pending' } })
        for (const event of accidentalOutbox) {
          event.status = 'failed'
          event.errorMessage = 'Retired acceptance-only duplicate after identity decision UI regression verification.'
          event.completedAt = new Date()
        }
        if (accidentalOutbox.length) await outboxRepository.save(accidentalOutbox)
      }
    }
    const oldDecisions = await identityRepository.find({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, sourceRecordId, status: 'approved' } })
    for (const decision of oldDecisions) {
      decision.status = 'superseded'
      decision.revision += 1
    }
    if (oldDecisions.length) await identityRepository.save(oldDecisions)
    source.materialMasterId = target.id
    source.mappedMaterialRevision = target.canonicalRevision ?? 1
    source.mappingStatus = 'mapped'
    source.revision += 1
    await sourceRepository.save(source)
    await identityRepository.save(identityRepository.create({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      createdById: scope.userId,
      sourceRecordId,
      canonicalMaterialId: target.id,
      decisionType: 'merge_identity',
      status: 'approved',
      confidence: source.mappingConfidence,
      sourceRecordRevision: source.revision,
      canonicalRevision: target.canonicalRevision ?? 1,
      rationale: 'Acceptance repair: drawing source explicitly represents the price-linked Canonical Material.',
      decidedById: scope.userId,
      decidedAt: new Date(),
      revision: 1
    }))
    await outboxRepository.save(outboxRepository.create({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      createdById: scope.userId,
      topic: 'source_mapping_approved',
      aggregateId: sourceRecordId,
      aggregateRevision: source.revision,
      payload: { canonicalMaterialId: target.id, repairedAcceptanceIdentity: true },
      status: 'pending',
      attempts: 0,
      availableAt: new Date()
    }))
    if (state.standardizationCaseId) {
      const standardizationCase = await caseRepository.findOne({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId, id: state.standardizationCaseId } })
      if (standardizationCase) {
        standardizationCase.status = 'standardized'
        standardizationCase.revision += 1
        await caseRepository.save(standardizationCase)
      }
    }
    return { canonicalMaterialId: target.id, retiredDuplicateMaterialId: accidentalMaterialId === target.id ? undefined : accidentalMaterialId }
  })
  const next = { ...state, ...result, stage: 'standardized' }
  saveState(next)
  return next
}

async function status(dataSource, state, scope) {
  const counts = {}
  for (const [label, entity] of [
    ['documents', DrawingSourceDocument],
    ['runs', DrawingExtractionRun],
    ['observations', DrawingAttributeObservation],
    ['characteristics', DrawingMaterialCharacteristic],
    ['standardizationCases', DrawingStandardizationCase],
    ['sourceRecords', SourceMaterialRecord]
  ]) {
    counts[label] = await dataSource.getRepository(entity).count({ where: { tenantId: scope.tenantId, organizationId: scope.organizationId } })
  }
  const canonical = await dataSource.getRepository(BomMaterialMaster).findOne({
    where: {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      materialNo: MATERIAL_NO,
      isStandard: true
    },
    order: { updatedAt: 'DESC' }
  })
  return { ...state, canonicalMaterialId: state.canonicalMaterialId || canonical?.id, counts }
}

async function main() {
  const command = process.argv[2] || 'status'
  const scope = {
    tenantId: requireEnv('BOM_ACCEPTANCE_TENANT_ID'),
    organizationId: requireEnv('BOM_ACCEPTANCE_ORGANIZATION_ID'),
    userId: requireEnv('BOM_ACCEPTANCE_USER_ID')
  }
  const app = await NestFactory.createApplicationContext(DrawingStandardizationAcceptanceRootModule, {
    logger: ['error', 'warn']
  })
  try {
    const dataSource = app.get(DataSource)
    let state
    if (command === 'create') state = await createFixture(dataSource, scope)
    else if (command === 'submit') state = await submitStandardization(app, loadState(), scope)
    else if (command === 'approve') state = await approveStandardization(app, dataSource, loadState(), scope)
    else if (command === 'repair') state = await repairAcceptanceIdentity(dataSource, loadState(), scope)
    else if (command === 'status') state = await status(dataSource, loadState(), scope)
    else throw new Error(`Unknown command: ${command}; expected create, submit, approve, repair, or status`)
    process.stdout.write(`${JSON.stringify(await status(dataSource, state, scope), null, 2)}\n`)
  } finally {
    await app.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})

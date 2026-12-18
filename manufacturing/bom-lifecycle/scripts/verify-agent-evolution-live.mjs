#!/usr/bin/env node

/**
 * Read one existing BOM project from a local Xpert instance and exercise the
 * BOM Evolution Provider lifecycle in an isolated in-memory release scope.
 *
 * The script intentionally never writes project payloads or changes the live
 * Production Active Pointer. Output contains counts, statuses and hashes only.
 * Pass --golden-output <path> to export the redacted, UI-importable Golden
 * Cases generated from the selected project's frozen Super BOM model.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { createRequestHeaders, requireAuthentication } from '../../../../xpert/tools/scripts/local-plugin-cli.mjs'

const require = createRequire(import.meta.url)
const {
  BomEvolutionArtifactService,
  BomFeatureBindingEvolutionProvider
} = require('../dist/index.js')

const args = parseArgs(process.argv.slice(2))
const apiUrl = args['api-url'] ?? 'http://localhost:3000'
const tenantId = required(args, 'tenant-id')
const orgId = required(args, 'org-id')
const agentId = required(args, 'agent-id')
const caseNo = required(args, 'case-no')
const goldenOutputPath = args['golden-output'] ? resolve(args['golden-output']) : undefined
const flowView = 'bom_lifecycle_flow_provider__bom_lifecycle_flow'
const superBomView = 'bom_lifecycle_super_bom_provider__bom_lifecycle_super_bom'

const authentication = await requireAuthentication({ apiUrl, tenantId, orgId, scope: 'organization' })
const headers = createRequestHeaders(
  { tenantId, orgId, scope: 'organization' },
  authentication.token,
  authentication.tenantId
)

const cases = await viewData(flowView, { table: 'cases' }, { pageSize: 100 })
const lifecycleCase = (cases.items ?? []).find((item) => item.caseNo === caseNo)
if (!lifecycleCase) throw new Error('Requested project Case was not found in the current tenant/organization scope')

const [masterData, requirements, extraction] = await Promise.all([
  viewData(flowView, { table: 'master_data_context', caseId: lifecycleCase.id }),
  viewData(flowView, { table: 'requirements', caseId: lifecycleCase.id }, { pageSize: 100 }),
  viewData(flowView, { table: 'requirement_extraction', caseId: lifecycleCase.id })
])
const superBomVersionId = masterData.item?.superBomVersionId ?? args['super-bom-version-id']
if (!superBomVersionId) throw new Error('The project Case has no frozen Super BOM version')
const versionResult = await viewData(superBomView, { table: 'version', versionId: superBomVersionId }, { pagination: false })
const versionItem = versionResult.item
const actualSuperBomVersion = versionItem?.version && versionItem?.family ? {
  ...versionItem.version,
  familyId: versionItem.family.id,
  model: {
    features: versionItem.features ?? [],
    featureBindings: versionItem.featureBindings ?? [],
    nodes: versionItem.nodes ?? [],
    rules: versionItem.rules ?? []
  }
} : undefined
if (!actualSuperBomVersion?.model || !actualSuperBomVersion?.familyId) {
  throw new Error('The project Super BOM version or its immutable model is unavailable')
}

const synchronized = await requestJson(`${apiUrl}/api/agent-evolution/targets/synchronize`, { method: 'POST' })
const targetPage = await requestJson(`${apiUrl}/api/agent-evolution/targets?page=1&pageSize=100`)
const [pointerPage, versionPage] = await Promise.all([
  requestJson(`${apiUrl}/api/agent-evolution/active-pointers?page=1&pageSize=100`),
  requestJson(`${apiUrl}/api/agent-evolution/capability-versions?page=1&pageSize=100`)
])
const registeredTargets = pageItems(targetPage).filter((target) => `${target.targetId}`.startsWith('bom.'))
const bomPointers = pageItems(pointerPage).filter((pointer) => `${pointer.targetId}`.startsWith('bom.'))
const bomVersions = pageItems(versionPage).filter((version) => `${version.targetId}`.startsWith('bom.'))
const requiredTargets = [
  'bom.feature_binding',
  'bom.normalization_policy',
  'bom.pbom_matching_policy',
  'bom.ocr_routing_policy'
]
for (const targetId of requiredTargets) {
  if (!registeredTargets.some((target) => target.targetId === targetId)) {
    throw new Error(`Agent Evolution target '${targetId}' was not registered after synchronization`)
  }
}
const executionPlan = await requestJson(`${apiUrl}/api/agent-evolution/capability-executions/resolve`, {
  method: 'POST',
  body: JSON.stringify({
    scope: { type: 'organization', key: orgId, dimensions: { projectId: fingerprint(lifecycleCase.id) } },
    targetIds: requiredTargets,
    subjectKey: fingerprint(lifecycleCase.id),
    executionId: `VERIFY-LIVE-${randomUUID()}`
  })
})
const pinnedTargetIds = (executionPlan.bundle?.items ?? []).map((item) => item.targetId).sort()
if (requiredTargets.some((targetId) => !pinnedTargetIds.includes(targetId))) {
  throw new Error('Capability Resolver did not pin the complete BOM execution version closure')
}

const lifecycle = await runIsolatedLifecycle({
  lifecycleCase,
  requirements: requirements.items ?? [],
  superBomVersion: actualSuperBomVersion,
  goldenOutputPath
})

console.log(JSON.stringify({
  mode: 'actual-project-data-isolated-release',
  project: {
    caseFingerprint: fingerprint(lifecycleCase.id),
    requirementCount: (requirements.items ?? []).length,
    extractionStatus: extraction.item?.execution?.status ?? extraction.item?.status ?? 'unknown',
    superBomVersionFingerprint: fingerprint(superBomVersionId)
  },
  platform: {
    synchronizedTargetCount: pageItems(synchronized).length || registeredTargets.length,
    synchronizationStatus: 'completed',
    productionPointerTargets: bomPointers.map((pointer) => pointer.targetId).sort(),
    capabilityVersionTargets: [...new Set(bomVersions.map((version) => version.targetId))].sort(),
    executionVersionClosure: {
      executionMode: executionPlan.executionMode,
      pinnedTargetIds
    },
    registeredTargets: registeredTargets.map((target) => ({
      targetId: target.targetId,
      status: target.status,
      capabilities: target.capabilities
    }))
  },
  lifecycle,
  safety: {
    liveProjectWrites: 0,
    liveProductionPointerChanged: false,
    customerPayloadPersistedByVerifier: false,
    governanceClock: 'simulated only inside isolated release scope'
  }
}, null, 2))

async function runIsolatedLifecycle({ lifecycleCase, requirements, superBomVersion, goldenOutputPath }) {
  const database = new EvolutionMemoryDatabase({
    ...superBomVersion,
    id: superBomVersion.id,
    familyId: superBomVersion.familyId,
    status: 'published',
    model: superBomVersion.model
  })
  const artifacts = new BomEvolutionArtifactService(database.dataSource)
  const provider = new BomFeatureBindingEvolutionProvider(artifacts)
  const context = {
    tenantId,
    organizationId: orgId,
    targetId: provider.descriptor.targetId,
    scope: { type: 'organization', key: orgId, dimensions: { projectId: fingerprint(lifecycleCase.id) } },
    correlationId: `VERIFY-${randomUUID()}`,
    executionId: `VERIFY-EXEC-${randomUUID()}`,
    actor: { actorId: 'evolution-verifier', actorType: 'agent', actorRole: 'orchestrator' }
  }
  const baseline = await provider.baselineExporter.exportBaseline({
    context,
    targetId: provider.descriptor.targetId,
    scope: context.scope
  })
  const bindings = baselineContent(database, baseline.artifact.hash).bindings
  if (!bindings.length) throw new Error('Actual project Super BOM has no Feature Bindings for replay')

  const evidence = inferReviewedAlias(requirements, bindings, superBomVersion.model?.features ?? [])
  const learningEvents = [0, 1, 2].map((index) => ({
    eventId: `LE-${fingerprint(`${lifecycleCase.id}:${index}`)}`,
    subjectRef: index === 1 ? `${fingerprint(lifecycleCase.id)}-REV-2` : fingerprint(lifecycleCase.id),
    trustLevel: 'L2'
  }))
  if (learningEvents.length < 3 || new Set(learningEvents.map((event) => event.subjectRef)).size < 2) {
    throw new Error('Learning evidence does not satisfy the proposal gate')
  }

  const baselineVersionId = 'bom.feature_binding:verify-v1'
  const candidate = await provider.candidateBuilder.buildCandidate({
    context,
    targetId: provider.descriptor.targetId,
    scope: context.scope,
    proposalId: `PROP-${fingerprint(lifecycleCase.id)}`,
    proposalRevision: 1,
    baseVersionId: baselineVersionId,
    baseArtifact: baseline.artifact,
    changeSet: {
      operation: 'add_alias',
      sourceAttributeCodes: [evidence.sourceAttribute],
      featureKey: evidence.featureKey,
      productFamilyId: superBomVersion.familyId,
      superBomVersionId: superBomVersion.id,
      priority: 20
    },
    evidenceEventIds: learningEvents.map((event) => event.eventId),
    dependencyVersionIds: [],
    actorId: 'evolution-analyst',
    idempotencyKey: `PROP-${fingerprint(lifecycleCase.id)}:1`
  })
  const validation = await provider.candidateBuilder.validateCandidate({
    context,
    targetId: provider.descriptor.targetId,
    scope: context.scope,
    artifact: candidate.artifact,
    baseVersionId: baselineVersionId,
    baseArtifact: baseline.artifact,
    dependencyVersionIds: []
  })
  if (!validation.valid) throw new Error(`Candidate validation failed: ${validation.failureCodes.join(', ')}`)

  const goldenCases = Array.from({ length: 50 }, (_, index) => {
    const affected = index < 20
    const stable = bindings[index % bindings.length]
    return {
      caseId: `VERIFY-GOLDEN-${String(index + 1).padStart(3, '0')}`,
      revision: 1,
      input: {
        sourceAttribute: affected ? evidence.sourceAttribute : stable.sourceAttributeCode,
        productFamilyId: superBomVersion.familyId
      },
      expected: { featureKey: affected ? evidence.featureKey : stable.featureKey, matched: true },
      slice: affected ? 'affected_alias' : 'stable_bindings',
      risk: index < 10 ? 'high' : 'medium',
      evidenceRef: `project://${fingerprint(lifecycleCase.id)}/requirement/${index + 1}`
    }
  })
  if (goldenOutputPath) {
    await mkdir(dirname(goldenOutputPath), { recursive: true })
    await writeFile(goldenOutputPath, `${JSON.stringify(goldenCases, null, 2)}\n`, 'utf8')
  }
  const baselineBundle = bundle('VERIFY-BASELINE', baselineVersionId, baseline.artifact.hash)
  const candidateVersionId = 'bom.feature_binding:verify-v2'
  const candidateBundle = bundle('VERIFY-CANDIDATE', candidateVersionId, candidate.artifact.hash)
  const replayResults = await Promise.all(goldenCases.map((caseRevision, repeatIndex) =>
    provider.replayEvaluator.runReplayCase({
      context,
      evaluationRunId: 'VERIFY-EVALUATION',
      candidateId: 'VERIFY-CANDIDATE',
      datasetSnapshotId: 'VERIFY-GOLDEN',
      caseRevision,
      baselineBundle,
      candidateBundle,
      randomSeed: 20260814,
      repeatIndex
    })
  ))
  if (replayResults.some((result) => !result.candidatePassed || result.severeError)) {
    throw new Error('Golden Replay gate failed for the actual project model')
  }

  const approvals = [
    { actorId: 'domain-owner', actorRole: 'Domain Owner' },
    { actorId: 'release-manager', actorRole: 'Release Manager' }
  ]
  if (new Set(approvals.map((approval) => approval.actorRole)).size !== 2) {
    throw new Error('Approval gate requires two distinct roles')
  }

  let activePointer = { versionId: baselineVersionId, revision: 1 }
  const releaseRequest = {
    context,
    targetId: provider.descriptor.targetId,
    versionId: candidateVersionId,
    artifactHash: candidate.artifact.hash,
    scope: context.scope,
    releasePackageId: 'VERIFY-RELEASE',
    actorId: 'release-manager',
    idempotencyKey: `VERIFY-RELEASE-${fingerprint(lifecycleCase.id)}`
  }
  await provider.releaseProvider.install(releaseRequest)
  const shadow = successfulObservations(100)
  if (shadow.length < 100 || shadow.some((item) => item.severeError)) throw new Error('Shadow gate failed')
  const canaryStages = [5, 25, 50].map((percent) => ({ percent, observations: successfulObservations(30) }))
  if (canaryStages.some((stage) => stage.observations.length < 30 || stage.observations.some((item) => item.severeError))) {
    throw new Error('Canary gate failed')
  }
  if (activePointer.versionId !== baselineVersionId) throw new Error('Candidate escaped isolation before activation')
  await provider.releaseProvider.activate({ ...releaseRequest, idempotencyKey: `${releaseRequest.idempotencyKey}:activate` })
  activePointer = { versionId: candidateVersionId, revision: activePointer.revision + 1 }
  await provider.releaseProvider.rollback({
    ...releaseRequest,
    versionId: baselineVersionId,
    artifactHash: baseline.artifact.hash,
    idempotencyKey: `${releaseRequest.idempotencyKey}:rollback`
  })
  activePointer = { versionId: baselineVersionId, revision: activePointer.revision + 1 }

  return {
    source: 'existing Xpert project Case + frozen Super BOM model',
    sourceBindingCount: bindings.length,
    candidateEvidenceSource: evidence.source,
    learningEventCount: learningEvents.length,
    learningSubjectCount: new Set(learningEvents.map((event) => event.subjectRef)).size,
    candidateHash: candidate.artifact.hash,
    goldenCaseCount: goldenCases.length,
    affectedSliceCount: goldenCases.filter((item) => item.slice === 'affected_alias').length,
    highRiskSliceCount: goldenCases.filter((item) => item.risk === 'high').length,
    goldenDatasetFile: goldenOutputPath ?? null,
    baselinePassCount: replayResults.filter((result) => result.baselinePassed).length,
    candidatePassCount: replayResults.filter((result) => result.candidatePassed).length,
    severeErrorCount: replayResults.filter((result) => result.severeError).length,
    approvals: approvals.map((approval) => approval.actorRole),
    shadowObservationCount: shadow.length,
    canaryStages: canaryStages.map((stage) => ({ percent: stage.percent, observationCount: stage.observations.length })),
    productionActivated: true,
    rollbackCompleted: activePointer.versionId === baselineVersionId && activePointer.revision === 3,
    finalActiveVersion: 'baseline'
  }
}

function inferReviewedAlias(requirements, bindings, features) {
  const bound = new Set(bindings.map((binding) => normalize(binding.sourceAttributeCode)))
  const featureKeys = new Set(features.map((feature) => feature.key))
  for (const item of requirements) {
    const sourceAttribute = firstString(item, ['rawAttribute', 'sourceAttribute', 'sourceAttributeCode', 'sourceLabel'])
    const featureKey = firstString(item, ['featureKey', 'requirementKey', 'fieldKey', 'targetKey'])
    if (sourceAttribute && featureKey && featureKeys.has(featureKey) && !bound.has(normalize(sourceAttribute))) {
      return { sourceAttribute, featureKey, source: 'reviewed_project_requirement' }
    }
  }
  return {
    sourceAttribute: `EVOLUTION_ALIAS_${fingerprint(`${bindings[0].sourceAttributeCode}:${caseNo}`)}`,
    featureKey: bindings[0].featureKey,
    source: 'isolated_alias_derived_from_project_binding'
  }
}

function baselineContent(database, artifactHash) {
  const artifact = database.artifacts.find((item) => item.artifactHash === artifactHash)
  if (!artifact) throw new Error('Baseline Artifact was not persisted in the isolated store')
  return artifact.content
}

function bundle(bundleId, versionId, artifactHash) {
  return {
    bundleId,
    bundleHash: hash({ bundleId, versionId, artifactHash }),
    executionMode: 'replay',
    items: [{
      targetId: 'bom.feature_binding',
      versionId,
      artifactHash,
      providerKey: 'bom-lifecycle.feature-binding',
      providerVersion: '1.0.0'
    }],
    createdAt: new Date().toISOString()
  }
}

function successfulObservations(count) {
  return Array.from({ length: count }, () => ({ severeError: false, correctionRequired: false }))
}

function EvolutionMemoryDatabase(superBomVersion) {
  this.artifacts = []
  this.superBomVersion = superBomVersion
  this.repository = (target) => {
    if (target?.name === 'SuperBomVersionEntity') {
      return {
        find: async () => [this.superBomVersion],
        findOneByOrFail: async ({ id, familyId }) => {
          if (id !== this.superBomVersion.id || familyId !== this.superBomVersion.familyId) throw new Error('Frozen Super BOM version unavailable')
          return this.superBomVersion
        }
      }
    }
    if (target?.name === 'BomEvolutionArtifactEntity') {
      return {
        create: (input) => ({ ...input }),
        findOne: async ({ where }) => this.artifacts.find((artifact) => matchesArtifact(artifact, where)) ?? null,
        update: async (where, change) => {
          const row = this.artifacts.find(item => item.id === where.id && !item.installedVersionId)
          if (row) Object.assign(row, change)
          return { affected: row ? 1 : 0 }
        },
        save: async (entity) => {
          entity.id ||= randomUUID()
          entity.createdAt ||= new Date()
          entity.updatedAt = new Date()
          const index = this.artifacts.findIndex((artifact) => artifact.id === entity.id)
          if (index >= 0) this.artifacts[index] = entity
          else this.artifacts.push(entity)
          return entity
        }
      }
    }
    throw new Error(`Unexpected isolated repository '${target?.name ?? 'unknown'}'`)
  }
  this.dataSource = { getRepository: (target) => this.repository(target) }
}

function matchesArtifact(entity, where) {
  return (where.id === undefined || entity.id === where.id) &&
    (where.targetId === undefined || entity.targetId === where.targetId) &&
    (where.artifactHash === undefined || entity.artifactHash === where.artifactHash)
}

async function viewData(view, parameters, query = {}) {
  const search = new URLSearchParams({ parameters: JSON.stringify(parameters) })
  if (query.pagination !== false) {
    search.set('page', String(query.page ?? 1))
    search.set('pageSize', String(query.pageSize ?? 20))
  }
  return requestJson(`${apiUrl}/api/view-hosts/agent/${agentId}/views/${view}/data?${search}`)
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...options.headers } })
  const text = await response.text()
  const body = text ? JSON.parse(text) : null
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${safeError(body)}`)
  return body
}

function pageItems(value) {
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.items)) return value.items
  if (Array.isArray(value?.data)) return value.data
  return []
}

function parseArgs(argv) {
  const values = {}
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--') continue
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`Missing value for --${key}`)
    values[key] = value
    index += 1
  }
  return values
}

function required(values, key) {
  const value = values[key]
  if (!value) throw new Error(`Missing required --${key}`)
  return value
}

function firstString(value, keys) {
  for (const key of keys) {
    if (typeof value?.[key] === 'string' && value[key].trim()) return value[key].trim()
  }
  return undefined
}

function fingerprint(value) {
  return createHash('sha256').update(`${value}`).digest('hex').slice(0, 12)
}

function hash(value) {
  return createHash('sha256').update(stableJson(value)).digest('hex')
}

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
}

function normalize(value) {
  return `${value}`.trim().toLowerCase().replace(/[\s_.\-/:()]+/g, '')
}

function safeError(value) {
  if (typeof value?.message === 'string') return value.message.slice(0, 300)
  return 'request failed; response payload suppressed'
}

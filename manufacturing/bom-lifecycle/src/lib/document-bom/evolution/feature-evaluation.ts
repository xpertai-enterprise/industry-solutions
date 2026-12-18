import { revisionProductDataset, revisionProductCheck, revisionRuleCheck } from './feature-revision-impact'
import { isFeatureRevision } from './feature-revision-contracts'
import { applyFeatureRevision } from './feature-revision'
import { requireFeatureCandidate } from './feature-candidate'
import { selectSuperBomFeatures } from '../../domain/super-bom-model'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { PBOM_PRIORITY_ALGORITHM } from '../../domain/pbom-priority-matching'
import type { EntityManager } from 'typeorm'
import { parseSuperBomModel, type SuperBomModel } from '../../domain/super-bom-model'
import type { LifecycleScope } from '../../domain/types'
import { PbomRootEntity, PbomNodeEntity } from '../../infrastructure/entities'
import { scopedWhere } from '../../application/core/scope'
import { documentHash, documentPayload } from '../runtime/document-bom.store'
import { assessDocumentCandidate, rankDocumentCandidates, compileDocumentPlan, featureDiagnostics, materializeDocumentBom, validateEngineeringTree, type EngineeringMatch } from '../runtime/engineering'
import type { DocumentFeatureObservation, DocumentChangeIntent, DocumentProductInput } from '../runtime/contracts'
import type { EvolutionCheck, EvolutionChangeEvaluation, EvolutionChange } from '@xpert-ai/contracts'
import type { FeatureChangeRequestEntity, ProductRequirementGapEntity } from './entities'
import { familyReferenceValues, projectReferenceBom } from './pbom-compatibility'
import { semanticKey } from './feature-candidate'
import { DomainRuleViolation } from '../../domain/errors'

const DATASET_VERSION = 'super-bom-feature-release@4'
const MAINTAINED_REGRESSION = [
  { key: 'rated_power', type: 'number', unit: 'kW', value: 150, expected: true },
  { key: 'rated_power', type: 'number', unit: 'SET', value: 2, expected: false },
  { key: 'rated_power', type: 'number', unit: 'kW', value: '150', expected: false },
  { key: 'rated_voltage', type: 'number', unit: 'V', value: 800, expected: true },
  { key: 'protection', type: 'enum', unit: undefined, value: 'IP67', expected: true },
  { key: 'protection', type: 'enum', unit: undefined, value: 'INVALID', expected: false },
  { key: 'cooling', type: 'string', unit: undefined, value: 'liquid', expected: true },
  { key: 'cooling', type: 'string', unit: undefined, value: 3, expected: false }
] as const

export async function evaluateFeatureResource(input: {
  extractionEvaluation?: { hash: string; checks: EvolutionCheck[] };
  manager: EntityManager; scope: LifecycleScope; request: FeatureChangeRequestEntity; gap: ProductRequirementGapEntity;
  baseline: SuperBomModel; model: SuperBomModel; observations: DocumentFeatureObservation[]; productInput: DocumentProductInput; intents: DocumentChangeIntent[]; change: EvolutionChange
}): Promise<EvolutionChangeEvaluation> {
  const { manager, scope, request, gap, baseline, model, change } = input
  const candidate = requireFeatureCandidate(request)
  const key = candidate.kind === 'new_feature' ? candidate.feature.key : candidate.featureKey
  const feature = getSuperBomFeatures(model).find((item) => item.key === key)!
  // Enum candidates have their own proposed values. A historical missing-value gap
  // is not a positive test input, and must not overwrite the product snapshot.
  const sourceObservation: DocumentFeatureObservation = { featureKey: key, value: gap.input.value, ...(gap.input.unit ? { unit: gap.input.unit } : {}), confidence: 1, evidence: request.evidence ?? gap.input.evidence }
  const positiveObservations = candidate.kind === 'enum_extension'
    ? candidate.options.map((option) => ({ ...sourceObservation, value: feature.valueType === 'multi_enum' ? [option.value] : option.value }))
    : [sourceObservation]
  const observation = input.observations.find((item) => item.featureKey === key && item.value != null) ?? sourceObservation
  const observations = [...input.observations.filter((item) => item.featureKey !== key), observation]
  const checks: EvolutionCheck[] = input.extractionEvaluation?.checks.slice() ?? [{ checkId: 'raw_extraction_required', title: 'Raw extraction required', kind: 'evidence', origin: 'business_evidence', blocking: true, passed: false, details: 'A real raw-source extraction run is required before publication.', evidenceRefs: [] }]
  const check = (id: string, kind: EvolutionCheck['kind'], passed: boolean, details: string, origin: EvolutionCheck['origin'] = 'maintained_regression', blocking = true) => checks.push({ checkId: id, title: id, kind, passed, blocking, details, origin, evidenceRefs: gap.input.evidence.map((item) => `${item.sourceId}:${item.sourceRevision}:${item.chunkId}`) })
  const revision = isFeatureRevision(candidate)
  const positiveIssues = revision ? [] : positiveObservations.flatMap((item) => featureDiagnostics(selectSuperBomFeatures(model, [feature.key]), [item]))
  if (candidate.kind === 'enum_extension') {
    for (const option of candidate.options) {
      const supported = sourceObservation.evidence.some((item) => item.quote.includes(option.value) || item.quote.includes(option.label)) ||
        [sourceObservation, ...input.observations.filter((item) => item.featureKey === key)].some((item) =>
          (Array.isArray(item.value) ? item.value : [item.value]).includes(option.value) && item.evidence.some((proof) =>
            sourceObservation.evidence.some((source) => documentHash(source) === documentHash(proof))))
      if (!supported) positiveIssues.push(`enum_source_evidence_missing:${option.value}`)
    }
  }
  check('source_requirement_positive', 'evidence', positiveIssues.length === 0, revision ? 'The explicit human proposal is structurally valid. Source extraction and product compatibility are evaluated separately.' : positiveIssues.join('; ') || 'The labelled source value fits the proposed definition.', 'business_evidence')
  const expectedRevision = parseSuperBomModel(documentPayload(baseline))
  if (revision) applyFeatureRevision(expectedRevision, candidate, [])
  const semanticModel = (value: SuperBomModel) => ({ ...value, sourceEvidence: [], featureDefinitions: value.featureDefinitions.map(item => ({ ...item, evidenceIds: [] })), featureAssignments: value.featureAssignments.map(item => ({ ...item, evidenceIds: [] })) })
  check('existing_schema_preserved', 'regression', revision ? documentHash(semanticModel(expectedRevision)) === documentHash(semanticModel(model)) : getSuperBomFeatures(baseline).every((item) => item.key === key && candidate.kind === 'enum_extension'
    ? documentHash({ ...item, options: [], evidenceIds: [] }) === documentHash({ ...feature, options: [], evidenceIds: [] })
    : documentHash(item) === documentHash(getSuperBomFeatures(model).find((candidate) => candidate.key === item.key)!)) && documentHash(baseline.nodes) === documentHash(model.nodes) && documentHash(baseline.rules) === documentHash(model.rules), 'Only the explicitly submitted feature change is allowed; unrelated definitions, structure and rules remain unchanged.')
  if (candidate.kind === 'new_feature') check('optional_new_feature', 'schema', (!feature.required && !feature.matchPolicy.requiredForMatch && feature.matchPolicy.missingPolicy !== 'block'), 'The current contract value is not a global default or required match constraint.')
  const invalid = { ...observation, value: feature.valueType === 'number' ? 'not-a-number' : feature.valueType === 'boolean' ? 'not-a-boolean' : feature.valueType === 'multi_enum' ? 'not-an-array' : 987654 }
  check('new_feature_illegal_value', 'boundary', featureDiagnostics(selectSuperBomFeatures(model, [feature.key]), [invalid]).length > 0, 'An explicitly invalid typed value must be rejected.', 'generated_boundary')
  const baselineFeature = getSuperBomFeatures(baseline).find((item) => item.key === key)
  const outsideBaseline = revision ? Boolean(baselineFeature && baselineFeature.definitionRevision === candidate.definitionRevision) : candidate.kind === 'new_feature' ? !baselineFeature : candidate.options.every((option) =>
    !baselineFeature?.options.some((prior) => (prior['value'] ?? prior['code']) === option.value))
  check('outside_model_scope', 'boundary', outsideBaseline, revision ? 'The revision targets the exact existing baseline definition.' : 'The proposed additions are absent from the frozen baseline, including when unlisted values only warn.', 'generated_boundary')
  const names = [feature.key, feature.name, ...feature.aliases].map(semanticKey)
  check('no_duplicate_semantics', 'schema', revision || !getSuperBomFeatures(model).some((other) => other.key !== key && [other.key, other.name, ...other.aliases].some((term) => names.includes(semanticKey(term)))), 'New names and aliases do not duplicate existing feature semantics.')
  if (revision) checks.push(revisionRuleCheck(baseline, model, candidate), revisionProductCheck(await revisionProductDataset(manager, scope, request), baseline, model))
  for (const row of MAINTAINED_REGRESSION) {
    const regressionModel = parseSuperBomModel({ schemaVersion: 2, objectClasses: [], componentRoles: [], importDatasetRefs: [], featureAssignments: [{ key: row.key, definitionRef: row.key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' }], sourceEvidence: [], requirementCategories: [{ code: 'engineering', name: 'Engineering' }],
      featureDefinitions: [{ key: row.key, revision: 1, categoryKey: 'engineering', purposes: ['display'], name: row.key, requirementCategoryCode: 'engineering', valueType: row.type, ...(row.type === 'number' ? { unit: row.key === 'rated_voltage' ? 'V' : 'kW' } : {}), options: row.type === 'enum' ? [{ value: 'IP54' }, { value: 'IP67' }] : [] }], featureBindings: [], nodes: [], rules: [] })
    const accepted = featureDiagnostics(regressionModel, [{ ...observation, featureKey: row.key, value: row.value, unit: row.unit }]).length === 0
    check(`validator_${checks.length}`, 'regression', accepted === row.expected, `${row.key}; expected acceptance=${row.expected}; observed=${accepted}`)
  }
  const roots = await featureReferenceRoots(manager, scope, request)
  const projections = await Promise.all(roots.map((root) => projectReferenceBom(manager, scope, root, { id: request.draftVersionId!, contentHash: request.draftHash! }, model)))
  const projectedValues = projections.flatMap((projection) => projection.values.map((value) => ({ rootId: projection.rootId, featureKey: value.featureKey, featureName: value.featureKey, normalizedValue: value.value, unit: value.unit })))
  const specified = input.productInput.specifiedBom
  const eligibleRoots = roots.filter((root) => !specified || (root.itemNumber === specified.itemNumber && (!specified.version || root.version === specified.version)))
  const candidates = rankDocumentCandidates(model, observations, eligibleRoots, projectedValues)
  const selected = candidates[0]
  const blockers: string[] = featureDiagnostics(model, observations)
  const previews: string[] = []
  if (!selected) blockers.push(specified ? 'specified_bom_not_found' : 'no_reference_pbom')
  for (const root of roots) {
    const projection = projections.find((item) => item.rootId === root.id)!
    const values = projection.values.map((value) => ({ featureKey: value.featureKey, featureName: value.featureKey, normalizedValue: value.value, ...(value.unit ? { unit: value.unit } : {}) }))
    const nodes = await manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId: root.id }), order: { sortIndex: 'ASC' } })
    const lines = nodes.map((node) => ({ key: node.nodeKey, parentKey: node.parentNodeKey ?? null, materialNo: node.itemNumber, name: node.name, quantity: node.quantity, unit: node.unit, attributes: node.attributes, status: 'active' as const, change: 'unchanged' as const, materialStatus: 'formal' as const }))
    if (revision) {
      const referenceIssues = featureDiagnostics(model, values.map(value => ({ featureKey: value.featureKey, value: value.normalizedValue, unit: value.unit, confidence: 1, evidence: [] })))
      blockers.push(...referenceIssues.map(issue => `${root.itemNumber}:${issue}`))
      check(`reference_revision_${root.id}`, 'engineering', referenceIssues.length === 0, referenceIssues.join('; ') || 'Reference values satisfy the revised model.', 'business_evidence', false)
    }
    const baseValues = values.filter((value) => getSuperBomFeatures(baseline).some((field) => field.key === value.featureKey))
    const baseAssessment = assessDocumentCandidate(baseline, input.observations, baseValues)
    const unaffectedAssessment = assessDocumentCandidate(model, input.observations, baseValues)
    check(`existing_match_${root.id}`, 'regression', documentHash(baseAssessment) === documentHash(unaffectedAssessment), `Unchanged observations preserve the baseline matching result for ${root.itemNumber}.`, 'business_evidence', !revision)
    const missing = observations.filter((item) => !values.some((value) => value.featureKey === item.featureKey)).map((item) => item.featureKey)
    check(`reference_coverage_${root.id}`, 'engineering', missing.length === 0, `${root.itemNumber}: ${missing.length ? `reference_values_unknown:${missing.join(',')}` : 'all source requirements have independent reference values'}`, 'business_evidence', false)
    if (root.id !== selected?.id) continue
    if (missing.length) { blockers.push(`${root.itemNumber}:reference_values_unknown:${missing.join(',')}`); continue }
    const match: EngineeringMatch = { selectedRootId: root.id, rootContentHash: root.contentHash, candidates, lines, features: values, evaluatedAt: change.createdAt, algorithm: PBOM_PRIORITY_ALGORITHM }
    const plan = compileDocumentPlan(model, observations, input.intents, match)
    if (plan.blockers.length) { blockers.push(...plan.blockers.map((reason) => `${root.itemNumber}:${reason}`)); continue }
    const result = materializeDocumentBom(lines, plan.operations.map((operation) => ({ ...operation, status: 'accepted' })))
    const issues = validateEngineeringTree(result)
    blockers.push(...issues)
    previews.push(`${root.itemNumber}: ${plan.operations.length} changes; ${result.length} nodes; ${issues.length} structural issues`)
    check(`bom_quantity_preserved_${root.id}`, 'engineering', lines.every((line) => result.find((item) => item.key === line.key)?.quantity === line.quantity), 'Target feature simulation preserves the per-assembly quantities.', 'business_evidence', false)
  }
  check('engineering_preview', 'engineering', blockers.length === 0, [...previews, ...blockers].join('\n') || 'No reference data', 'business_evidence', false)
  return { runId: `RES-EVAL-${request.id}`, candidateHash: request.draftHash!, baselineHash: request.baselineHash,
    evidenceHash: change.evidenceHash, datasetVersion: DATASET_VERSION, datasetHash: featureDatasetHash(request, roots, input.extractionEvaluation?.hash),
    checks, readiness: [{ key: 'bom.engineering', label: { en_US: 'Engineering readiness', zh_Hans: '工程就绪' }, status: blockers.length ? 'blocked' : 'passed', reasons: blockers }], passed: checks.every((item) => !item.blocking || item.passed), completedAt: new Date().toISOString() }
}

export async function featureReferenceRoots(manager: EntityManager, scope: LifecycleScope, request: FeatureChangeRequestEntity) {
  const { roots } = await familyReferenceValues(manager, scope, { familyId: request.familyId })
  if (roots.length > 2000) throw new DomainRuleViolation('reference_dataset_limit', 'Narrow the product-family reference set before evaluating more than 2000 BOMs')
  return roots
}

export function featureDatasetHash(request: FeatureChangeRequestEntity, roots: PbomRootEntity[], rawDatasetHash?: string) {
  return documentHash(documentPayload({ version: DATASET_VERSION, rawDatasetHash: rawDatasetHash ?? null, regression: MAINTAINED_REGRESSION,
    candidate: request.candidateHash, evidence: request.sourceHash, observations: request.observationHash, engineeringInputs: request.engineeringInputs ?? null,
    roots: roots.map((root) => ({ id: root.id, hash: root.contentHash })).sort((a, b) => a.id.localeCompare(b.id)) }))
}

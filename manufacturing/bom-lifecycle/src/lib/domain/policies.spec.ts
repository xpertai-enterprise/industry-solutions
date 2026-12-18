import { LifecycleCaseAggregate } from './lifecycle-case.aggregate'
import { RevisionConflict } from './errors'
import { classifyConfidence, validateRequirementBaseline, validateTechnicalBom } from './policies'
import { QuotationAggregate } from './quotation.aggregate'
import { RequirementBaselineAggregate } from './requirement-baseline.aggregate'
import { TechnicalBomAggregate } from './technical-bom.aggregate'
import type { RequirementFact } from './types'

describe('lifecycle domain policies', () => {
  it('keeps LifecycleStage as a compatibility checkpoint while preserving optimistic revisions', () => {
    const aggregate = LifecycleCaseAggregate.restore({
      id: 'case-1', stage: 'inquiry_draft', revision: 3, blockers: [], versionBundle: {}
    })
    aggregate.assertRevision(3)
    aggregate.transition('evidence_processing')
    expect(aggregate.snapshot).toMatchObject({ stage: 'evidence_processing', revision: 4 })
    expect(() => aggregate.assertRevision(3)).toThrow(RevisionConflict)
    aggregate.transition('pricing')
    expect(aggregate.snapshot).toMatchObject({ stage: 'pricing', revision: 5 })
  })

  it('restarts notice preparation by releasing only current baseline and PBOM pointers', () => {
    const aggregate = LifecycleCaseAggregate.restore({
      id: 'case-notice-1',
      stage: 'baseline_locked',
      revision: 7,
      baselineId: 'baseline-locked-1',
      pbomMatchRunId: 'match-1',
      pbomSelectionId: 'selection-1',
      selectedPbomRootId: 'root-1',
      blockers: [{ code: 'old', stage: 'baseline_locked', message: 'old blocker' }],
      versionBundle: {
        requirementBaselineRevision: 2,
        caseFeatureSnapshotRevision: 2,
        pbomSelectionRevision: 1,
        pbomRootRevision: 4,
        pbomContentHash: 'pbom-hash',
        pbomMatchAlgorithmVersion: 'match-policy',
        masterDataContextRevision: 3,
        superBomContentHash: 'super-bom-hash'
      }
    })

    aggregate.restartNoticePreparation()

    expect(aggregate.snapshot).toEqual(expect.objectContaining({
      stage: 'difference_review',
      revision: 8,
      baselineId: undefined,
      pbomMatchRunId: undefined,
      pbomSelectionId: undefined,
      selectedPbomRootId: undefined,
      blockers: [],
      versionBundle: {
        masterDataContextRevision: 3,
        superBomContentHash: 'super-bom-hash'
      }
    }))
  })

  it('does not allow model confidence to auto-approve high-risk facts', () => {
    expect(classifyConfidence(0.99, 'critical')).toBe('low')
    expect(classifyConfidence(0.95, 'low')).toBe('high')
    expect(classifyConfidence(0.75, 'medium')).toBe('medium')
  })

  it('requires human evidence for low-confidence confirmed requirements', () => {
    const item: RequirementFact = {
      requirementKey: 'motor.voltage', category: 'electrical', rawValue: '380V', normalizedValue: 380,
      unit: 'V', status: 'confirmed', riskLevel: 'medium', confidence: 0.65, confidenceBand: 'low',
      evidence: [{ sourceType: 'technical_agreement', evidenceText: '额定电压 380V' }]
    }
    expect(validateRequirementBaseline([item]).map((issue) => issue.code)).toContain('low_confidence_requirement_unreviewed')
    item.evidence.push({ sourceType: 'human', evidenceText: '技术工程师确认 380V' })
    expect(validateRequirementBaseline([item])).toHaveLength(0)
  })

  it('does not turn an ordinary Agent candidate into a separate review blocker', () => {
    const item: RequirementFact = {
      requirementKey: 'motor.voltage', category: 'electrical', rawValue: '380V', normalizedValue: 380,
      unit: 'V', status: 'candidate', riskLevel: 'medium', confidence: 0.82, confidenceBand: 'medium',
      evidence: [{ sourceType: 'technical_agreement', evidenceText: '额定电压 380V' }]
    }

    expect(validateRequirementBaseline([item])).toHaveLength(0)
  })

  it('blocks BOM lock for hierarchy errors and unresolved new materials', () => {
    const issues = validateTechnicalBom([
      { lineKey: 'L2', parentLineKey: 'missing', level: 1, materialReferenceStatus: 'placeholder', quantity: 0, unit: 'EA', status: 'active' }
    ], [
      { placeholderKey: 'NEW-001', status: 'submitted' }
    ])
    expect(issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['missing_parent', 'invalid_quantity', 'material_request_missing', 'material_request_open']))
  })

  it('locks the principal aggregates only after their invariants pass', () => {
    const requirement = RequirementBaselineAggregate.restore({ id: 'baseline-1', revision: 1, status: 'draft', changeSummary: 'initial' })
    requirement.lock([{
      requirementKey: 'motor.voltage', category: 'electrical', rawValue: '380V', normalizedValue: 380, unit: 'V',
      status: 'confirmed', riskLevel: 'low', confidence: 0.95, confidenceBand: 'high',
      evidence: [{ sourceType: 'technical_agreement', evidenceText: '额定电压 380V' }]
    }], 'engineer-1', 'review complete')
    expect(requirement.snapshot.status).toBe('locked')

    const bom = TechnicalBomAggregate.restore({ id: 'bom-1', status: 'draft', changeSummary: 'initial', validationIssues: [] })
    bom.lock([{
      lineKey: 'ROOT', level: 0, materialNo: 'AUTO-MOTOR-001', materialName: 'Automotive traction motor', materialReferenceStatus: 'formal',
      quantity: 1, unit: 'EA', status: 'active'
    }], [], 'engineer-1', 'validated')
    expect(bom.snapshot.status).toBe('locked')

    const quotation = QuotationAggregate.restore({ id: 'quote-1', status: 'draft', totalAmount: '12000.00', changeSummary: 'initial' })
    quotation.lock('sales-1', 'price approved')
    expect(quotation.snapshot.status).toBe('locked')
  })
})

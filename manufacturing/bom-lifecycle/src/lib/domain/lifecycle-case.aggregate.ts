import { DomainRuleViolation, RevisionConflict } from './errors'
import { assertStageTransition } from './policies'
import type { LifecycleBlocker, LifecycleStage, VersionBundle } from './types'

export interface LifecycleCaseState {
  id: string
  stage: LifecycleStage
  revision: number
  baselineId?: string
  selectedPbomRootId?: string
  pbomMatchRunId?: string
  pbomSelectionId?: string
  technicalBomId?: string
  quotationId?: string
  contractId?: string
  productionReleaseId?: string
  technicalNoticeId?: string
  blockers: LifecycleBlocker[]
  versionBundle: VersionBundle
}

export class LifecycleCaseAggregate {
  private constructor(private readonly state: LifecycleCaseState) {}

  static restore(state: LifecycleCaseState) {
    return new LifecycleCaseAggregate({
      ...state,
      blockers: [...state.blockers],
      versionBundle: { ...state.versionBundle }
    })
  }

  get snapshot(): LifecycleCaseState {
    return {
      ...this.state,
      blockers: [...this.state.blockers],
      versionBundle: { ...this.state.versionBundle }
    }
  }

  assertRevision(expectedRevision: number): void {
    if (expectedRevision !== this.state.revision) {
      throw new RevisionConflict(expectedRevision, this.state.revision)
    }
  }

  transition(next: LifecycleStage, blockers: LifecycleBlocker[] = []): void {
    if (blockers.length) {
      this.state.blockers = [...blockers]
      throw new DomainRuleViolation('stage_blocked', blockers.map((item) => item.message).join('; '))
    }
    assertStageTransition(this.state.stage, next)
    this.state.stage = next
    this.state.blockers = []
    this.state.revision += 1
  }

  bind(
    reference: 'baselineId' | 'selectedPbomRootId' | 'pbomMatchRunId' | 'pbomSelectionId' | 'technicalBomId' | 'quotationId' | 'contractId' | 'productionReleaseId' | 'technicalNoticeId',
    id: string,
    version: Partial<VersionBundle> = {}
  ): void {
    this.state[reference] = id
    this.state.versionBundle = { ...this.state.versionBundle, ...version }
  }

  bindVersions(version: Partial<VersionBundle>): void {
    this.state.versionBundle = { ...this.state.versionBundle, ...version }
  }

  /**
   * Starts a fresh technical-notice preparation generation while leaving every
   * previously frozen baseline, Feature snapshot and PBOM artifact immutable.
   * Only the Case's current pointers are released; the next identity-freeze
   * gate will bind a newly derived baseline and PBOM selection.
   */
  restartNoticePreparation(): void {
    this.state.baselineId = undefined
    this.state.pbomMatchRunId = undefined
    this.state.pbomSelectionId = undefined
    this.state.selectedPbomRootId = undefined
    const versionBundle = { ...this.state.versionBundle }
    const preparationVersionKeys: Array<keyof VersionBundle> = [
      'requirementBaselineRevision',
      'caseFeatureSnapshotRevision',
      'pbomVersion',
      'pbomSelectionPolicyVersion',
      'featureBindingVersion',
      'pbomSelectionRevision',
      'pbomRootRevision',
      'pbomContentHash',
      'pbomMatchAlgorithmVersion'
    ]
    for (const key of preparationVersionKeys) delete versionBundle[key]
    this.state.versionBundle = versionBundle
    this.state.stage = 'difference_review'
    this.state.blockers = []
    this.state.revision += 1
  }

  touch(): void {
    this.state.revision += 1
  }
}

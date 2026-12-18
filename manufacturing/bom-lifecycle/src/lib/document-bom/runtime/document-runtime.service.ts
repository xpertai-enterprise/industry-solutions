import { DocumentComponentService } from './document-component.service'
import { ConflictExperienceService } from '../conflicts/conflict-experience.service'
import { FeatureGapService } from '../evolution/feature-gap.service'
import { FeatureDraftTaskService } from '../evolution/feature-draft-task.service'
import { FeaturePublicationService } from '../evolution/feature-publication.service'
import { Injectable } from '@nestjs/common'
import { DomainRuleViolation } from '../../domain/errors'
import { DocumentProductService } from './document-product.service'
import { DocumentEngineeringService } from './document-engineering.service'
import { DocumentSourceService } from './document-source.service'
import { DOCUMENT_ACTION_SCHEMAS as schema, type DocumentActionKey } from './actions'
import { assertDocumentAuthority } from './document-bom.store'
import type { DocumentActor } from './contracts'
import { confirmFeaturesAndMatch } from './confirm-features-and-match'
import { ReferenceMatchRecoveryService } from './reference-match-recovery.service'

/** View and Agent inputs terminate at the same strict application boundary. */
@Injectable()
export class DocumentRuntimeService {
  constructor(private readonly products: DocumentProductService, private readonly engineering: DocumentEngineeringService, private readonly sources: DocumentSourceService, private readonly gaps: FeatureGapService, private readonly drafts: FeatureDraftTaskService, private readonly publication: FeaturePublicationService, private readonly conflicts: ConflictExperienceService, private readonly components: DocumentComponentService, private readonly referenceMatches: ReferenceMatchRecoveryService) {}
  referenceMatchStatus(actor: DocumentActor, caseId: string, productLineId: string) {
    return this.referenceMatches.status(actor, caseId, productLineId)
  }
  async execute(actor: DocumentActor, key: DocumentActionKey, raw: unknown) {
    assertDocumentAuthority(actor, key)
    const input = schema[key].parse(raw)
    // Source recovery must reach the revision/idempotency boundary even if another source cannot refresh.
    if ('caseId' in input && key !== 'retry_source' && key !== 'delete_source') await this.sources.refresh(actor, input.caseId)
    switch (key) {
      case 'create_case': return this.products.create(actor, schema.create_case.parse(raw))
      case 'retry_source': return this.sources.retry(actor, schema.retry_source.parse(raw))
      case 'delete_source': return this.sources.remove(actor, schema.delete_source.parse(raw))
      case 'upsert_product': return this.products.upsert(actor, schema.upsert_product.parse(raw))
      case 'correct_product_row': return this.products.correctRow(actor, schema.correct_product_row.parse(raw))
      case 'prepare_feature_extraction': throw new DomainRuleViolation('extraction_planner_required', 'Use document_plan_evidence to prepare the current extraction scope')
      case 'confirm_products': return this.products.confirmProducts(actor, schema.confirm_products.parse(raw))
      case 'review_product_scope': return this.products.reviewProductScope(actor, schema.review_product_scope.parse(raw))
      case 'reset_products': return this.products.resetProducts(actor, schema.reset_products.parse(raw))
      case 'bind_context': return this.products.bindContext(actor, schema.bind_context.parse(raw))
      case 'put_requirement_gap': {
        const receipt = await this.gaps.put(actor, schema.put_requirement_gap.parse(raw))
        return receipt
      }
      case 'submit_rule_feedback': return this.gaps.submitRuleFeedback(actor, schema.submit_rule_feedback.parse(raw))
      case 'request_feature_revision': {
        const receipt = await this.gaps.requestRevision(actor, schema.request_feature_revision.parse(raw))
        return receipt
      }
      case 'retry_feature_draft': return this.drafts.retry(actor, schema.retry_feature_draft.parse(raw))
      case 'promote_requirement_gap': {
        const receipt = await this.gaps.promote(actor, schema.promote_requirement_gap.parse(raw))
        return receipt
      }
      case 'resolve_requirement_gap': {
        const receipt = await this.gaps.resolve(actor, schema.resolve_requirement_gap.parse(raw))
        return receipt
      }
      case 'dismiss_requirement_gap': return this.gaps.dismiss(actor, schema.dismiss_requirement_gap.parse(raw))
      case 'publish_feature_change': return this.publication.publish(actor, schema.publish_feature_change.parse(raw))
      case 'reject_feature_change': return this.publication.reject(actor, schema.reject_feature_change.parse(raw))
      case 'adopt_feature_model': return this.publication.adopt(actor, schema.adopt_feature_model.parse(raw))
      case 'review_source_chunk': return this.products.reviewSourceChunk(actor, schema.review_source_chunk.parse(raw))
      case 'submit_conflict_analysis': return this.conflicts.submit(actor, schema.submit_conflict_analysis.parse(raw))
      case 'apply_conflict_experience': return this.conflicts.apply(actor, schema.apply_conflict_experience.parse(raw))
      case 'review_conflict_experience': return this.conflicts.review(actor, schema.review_conflict_experience.parse(raw))
      case 'put_feature_conflict': return this.products.putConflict(actor, schema.put_feature_conflict.parse(raw))
      case 'review_feature': return this.products.reviewFeature(actor, schema.review_feature.parse(raw))
      case 'put_features': return this.products.putFeatures(actor, schema.put_features.parse(raw))
      case 'put_feature': return this.products.putObservation(actor, schema.put_feature.parse(raw))
      case 'put_change_intent': return this.products.putIntent(actor, schema.put_change_intent.parse(raw))
      case 'remove_change_intent': return this.products.removeIntent(actor, schema.remove_change_intent.parse(raw))
      case 'finish_extraction': {
        const receipt = await this.products.finishExtraction(actor, schema.finish_extraction.parse(raw))
        return receipt
      }
      case 'confirm_features': return confirmFeaturesAndMatch(this.products, this.referenceMatches, actor, schema.confirm_features.parse(raw))
      case 'match_pbom': return this.engineering.match(actor, schema.match_pbom.parse(raw))
      case 'adopt_reference': return this.engineering.adoptReference(actor, schema.adopt_reference.parse(raw))
      case 'edit_component_change': return this.engineering.editComponent(actor, schema.edit_component_change.parse(raw))
      case 'review_plan_difference': return this.engineering.reviewDifference(actor, schema.review_plan_difference.parse(raw))
      case 'accept_unknown_references': return this.engineering.acceptUnknownReferences(actor, schema.accept_unknown_references.parse(raw))
      case 'search_component_materials': return this.components.search(actor, schema.search_component_materials.parse(raw))
      case 'put_component_change': return this.components.put(actor, schema.put_component_change.parse(raw))
      case 'compile_plan': return this.engineering.compile(actor, schema.compile_plan.parse(raw))
      case 'generate_bom_draft': return this.engineering.generateDraft(actor, schema.generate_bom_draft.parse(raw))
      case 'approve_change_plan': return this.engineering.approve(actor, schema.approve_change_plan.parse(raw))
      case 'confirm_reuse': return this.engineering.reuse(actor, schema.confirm_reuse.parse(raw))
      case 'materialize_bom': return this.engineering.materialize(actor, schema.materialize_bom.parse(raw))
      case 'resolve_material': return this.engineering.resolveMaterial(actor, schema.resolve_material.parse(raw))
      case 'validate_bom': return this.engineering.validate(actor, schema.validate_bom.parse(raw))
      case 'lock_bom': return this.engineering.lock(actor, schema.lock_bom.parse(raw))
      case 'reopen_product': return this.products.reopen(actor, schema.reopen_product.parse(raw))
      case 'submit_feature_investigation': throw new DomainRuleViolation('investigation_tool_required', 'Submit through the scoped feature investigation tool so current read and image receipts can be checked')
      case 'upload_source': throw new DomainRuleViolation('file_transport_required', 'Use the protected file upload action')
    }
  }
}

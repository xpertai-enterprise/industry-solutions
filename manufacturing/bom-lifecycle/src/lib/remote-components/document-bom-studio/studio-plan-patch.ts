import { z } from 'zod/v3'
import type { JsonObject } from '../bom-lifecycle-flow/src/bridge'
import type { LiveStudioData } from './LiveDocumentBomStudio'

const receiptSchema = z.object({
  data: z.object({
    receipt: z.object({
      caseId: z.string().optional(),
      dismissedGapIds: z.array(z.string()).optional(),
      documentRevision: z.number().int().positive().optional(),
      revision: z.number().int().positive(),
      caseRevision: z.number().int().positive(),
      productLineId: z.string().optional(),
      planPatch: z.object({
        planId: z.string(),
        reusablePlanId: z.string().optional(),
        phase: z.literal('plan_draft'),
        blockers: z.array(z.string()),
        operations: z.array(z.record(z.unknown())),
        proposedTree: z.array(z.record(z.unknown())),
        previewOmitted: z.array(z.string()),
        review: z.object({ featureKey: z.string() }).passthrough().optional(),
        reviews: z.array(z.object({ featureKey: z.string() }).passthrough()).optional()
      }).optional()
    }).passthrough()
  }).passthrough()
}).passthrough()

export function planReviewSaveFeedback(response: JsonObject, featureKey: string) {
  const parsed = receiptSchema.safeParse(response)
  const patch = parsed.success ? parsed.data.data.receipt.planPatch : undefined
  if (!patch) return undefined
  if (patch.blockers.includes(`reference_unit_mismatch:${featureKey}`)) return { level: 'warning' as const, message: 'planSavedUnitReview' as const }
  if (patch.blockers.some(code => code.split(':')[1] === featureKey)) return { level: 'warning' as const, message: 'planSavedReview' as const }
  const hasOperation = patch.operations.some(operation => operation['featureKey'] === featureKey || operation['id'] === `review:${featureKey}:structure`)
  return { level: 'success' as const, message: hasOperation ? 'planSaved' as const : 'planSavedNoChange' as const }
}

/** Replace the open product's change plan from the save receipt. A full studio reload stays the fallback. */
export function applyPlanPatch(data: LiveStudioData, response: JsonObject): LiveStudioData | undefined {
  const parsed = receiptSchema.safeParse(response)
  const receipt = parsed.success ? parsed.data.data.receipt : undefined
  const patch = receipt?.planPatch
  const snapshot = data.snapshot
  const runtime = data.response.runtime
  if (!receipt?.productLineId || !patch || !snapshot || !runtime) return undefined
  const blockers = patch.blockers.map((item) => ({ en_US: item, zh_Hans: item }))
  const productLineId = receipt.productLineId
  return {
    ...data,
    snapshot: {
      ...snapshot,
      case: { ...snapshot.case, revision: receipt.caseRevision },
      products: snapshot.products.map((product) => product.id !== productLineId ? product : {
        ...product,
        revision: receipt.revision,
        outcome: blockers.length ? 'blocked' : patch.operations.length ? 'change' : 'pending',
        bomChangePlanId: patch.planId,
        operations: patch.operations as typeof product.operations,
        blockers,
        proposedTree: patch.proposedTree as typeof product.proposedTree,
        previewOmitted: patch.previewOmitted
      })
    },
    response: {
      ...data.response,
      runtime: {
        ...runtime,
        caseRevision: receipt.caseRevision,
        products: runtime.products.map((product) => product.id !== productLineId ? product : {
          ...product,
          revision: receipt.revision,
          phase: patch.phase,
          reusablePlanId: patch.reusablePlanId,
          artifacts: { ...product.artifacts, plan: patch.planId },
          planReviews: (() => { const incoming = [...(patch.reviews ?? []), ...(patch.review ? [patch.review] : [])]; return incoming.length ? [...product.planReviews.filter((review) => !incoming.some((item) => item.featureKey === review.featureKey)), ...incoming as typeof product.planReviews] : product.planReviews })()
        })
      }
    }
  }
}

// The Case and its document have independent revisions. Only a contiguous
// receipt for the displayed product can be applied without rereading the step.
export function applyDismissalPatch(data: LiveStudioData, response: JsonObject, productId: string, input: JsonObject): LiveStudioData | undefined {
  const parsed = receiptSchema.safeParse(response)
  const receipt = parsed.success ? parsed.data.data.receipt : undefined
  const { snapshot } = data
  const runtime = data.response.runtime
  const product = snapshot?.products.find(row => row.id === productId)
  const live = runtime?.products.find(row => row.id === productId)
  if (!snapshot || !runtime || !product || !live || !receipt?.dismissedGapIds ||
      receipt.caseId !== snapshot.case.id || receipt.productLineId !== productId ||
      receipt.revision !== product.revision + 1 || live.revision !== product.revision ||
      receipt.caseRevision !== runtime.caseRevision + 1 || receipt.documentRevision !== snapshot.case.revision + 1 ||
      typeof input['reason'] !== 'string' || typeof input['gapId'] !== 'string') return
  const reason = input['reason'].trim()
  const ids = new Set(receipt.dismissedGapIds)
  if (!ids.has(input['gapId'])) return
  const affected = runtime.evolution.gaps.filter(gap => gap.productLineId === productId && ids.has(gap.id))
  if (!affected.some(gap => gap.id === input['gapId']) ||
      affected.some(gap => gap.input.category !== 'business_info' || gap.requestId || gap.mergedGapIds?.some(id => !ids.has(id)))) return
  const gaps = runtime.evolution.gaps.map(gap => affected.includes(gap)
    ? { ...gap, status: 'dismissed', resolutionReason: reason, input: { ...gap.input, engineeringImpact: false } }
    : gap)
  return {
    snapshot: { ...snapshot, case: { ...snapshot.case, revision: receipt.documentRevision },
      products: snapshot.products.map(row => row === product ? { ...row, revision: receipt.revision } : row) },
    response: { ...data.response, runtime: { ...runtime, caseRevision: receipt.caseRevision,
      products: runtime.products.map(row => row === live ? { ...row, revision: receipt.revision } : row),
      evolution: { ...runtime.evolution, gaps } } }
  }
}

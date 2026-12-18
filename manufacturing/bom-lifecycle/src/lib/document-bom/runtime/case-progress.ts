import { z } from 'zod/v3'
import type { DocumentProductPhase } from './contracts'

export const documentCaseProgressSchema = z.object({
  status: z.enum(['draft', 'active', 'completed']),
  stage: z.enum(['sources', 'products', 'product_confirmation', 'features', 'matching', 'changes', 'bom', 'validation', 'locking', 'completed']),
  productCount: z.number().int().nonnegative(),
  completedProductCount: z.number().int().nonnegative()
}).strict()
export type DocumentCaseProgress = z.infer<typeof documentCaseProgressSchema>

type ProductProgress = { phase: DocumentProductPhase }
type CaseProgress = { productsConfirmed: boolean }

export function isDocumentCaseComplete(document: CaseProgress, products: readonly ProductProgress[]) {
  return document.productsConfirmed && products.length > 0 && products.every(product => product.phase === 'locked' || product.phase === 'reused')
}

/** Workflow progress is derived from current products, not the legacy aggregate review flag or an Agent's execution status. */
export function documentCaseProgress(document: CaseProgress, products: readonly ProductProgress[], sourceCount: number): DocumentCaseProgress {
  const remaining = products.filter(product => product.phase !== 'locked' && product.phase !== 'reused')
  const counts = { productCount: products.length, completedProductCount: products.length - remaining.length }
  if (isDocumentCaseComplete(document, products)) return { status: 'completed', stage: 'completed', ...counts }
  if (!sourceCount && !products.length) return { status: 'draft', stage: 'sources', ...counts }
  if (!products.length) return { status: 'active', stage: 'products', ...counts }
  if (!document.productsConfirmed) return { status: 'active', stage: 'product_confirmation', ...counts }

  const stages: Array<{ stage: DocumentCaseProgress['stage']; phases: DocumentProductPhase[] }> = [
    { stage: 'features', phases: ['identified', 'features_draft'] },
    { stage: 'matching', phases: ['features_confirmed'] },
    { stage: 'changes', phases: ['matched', 'plan_draft'] },
    { stage: 'bom', phases: ['change_approved'] },
    { stage: 'validation', phases: ['bom_draft'] },
    { stage: 'locking', phases: ['validated'] }
  ]
  const stage = stages.find(item => remaining.some(product => item.phases.includes(product.phase)))!.stage
  return { status: 'active', stage, ...counts }
}

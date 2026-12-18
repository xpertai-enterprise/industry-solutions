import type { DocumentProductPhase } from './contracts'
import type { DocumentBomTab } from '../contracts'

export const phaseTab: Record<DocumentProductPhase, DocumentBomTab> = { identified: 'features', features_draft: 'features', features_confirmed: 'matching', matched: 'changes', plan_draft: 'changes', change_approved: 'bom', reused: 'history', bom_draft: 'bom', validated: 'validation', locked: 'history' }

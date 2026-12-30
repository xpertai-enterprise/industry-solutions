import { z } from 'zod/v3'
import type { JsonObject } from '../bom-lifecycle-flow/src/bridge'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'

const failureSchema = z.object({ success: z.boolean().optional(), message: z.union([z.string(), z.object({ zh_Hans: z.string().optional(), en_US: z.string().optional() })]).optional(), data: z.object({ errorCode: z.string().optional(), targets: z.array(z.string()).optional() }).passthrough().optional() }).passthrough()
export class StudioActionFailure extends Error {
  constructor(message: string, readonly code?: string, readonly targets: string[] = []) { super(message) }
}
export function checkResponse(response: JsonObject) {
  const parsed = failureSchema.parse(response)
  if (parsed.success === false) throw new StudioActionFailure(typeof parsed.message === 'string' ? parsed.message : parsed.message?.zh_Hans ?? parsed.message?.en_US ?? '操作失败', parsed.data?.errorCode, parsed.data?.targets)
}
export function describeActionFailure(reason: Error, product: Pick<StudioRuntime['products'][number], 'featureContract'> | undefined, i18n: StudioI18n) {
  const definitions = product?.featureContract ?? []
  const unitError = definitions.find(f => f.unit && reason.message === `feature_unit_mismatch:${f.key}:${f.unit}`)
  if (unitError) return { featureKeys: [unitError.key], message: i18n.t('featureUnitCorrection', { name: unitError.name, unit: unitError.unit }) }
  const keys = reason instanceof StudioActionFailure ? reason.targets : []
  // Older servers returned only a field key. Keep that failure actionable during upgrades.
  const featureKeys = [...new Set([...keys, ...(definitions.some(f => f.key === reason.message) ? [reason.message] : [])])].filter(key => definitions.some(f => f.key === key))
  const conflict = reason instanceof StudioActionFailure && reason.code === 'source_conflict_unresolved'
  return { featureKeys, message: conflict && featureKeys.length ? i18n.t('progressConflictConfirmation', { names: featureKeys.map(key => definitions.find(f => f.key === key)!.name).join('、') }) : reason.message }
}

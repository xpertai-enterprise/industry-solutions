import { z } from 'zod'

export const erpCoreErrorCodeSchema = z.enum([
  'validation_failed',
  'scope_mismatch',
  'invalid_reference',
  'invalid_transition',
  'revision_conflict',
  'duplicate_action',
  'adapter_conflict',
  'adapter_not_registered',
  'receipt_conflict',
  'receipt_not_found',
  'not_authorized',
  'missing_evidence',
  'confirmation_required',
  'unsupported_operation',
  'outbox_not_found',
])

export type ErpCoreErrorCode = z.infer<typeof erpCoreErrorCodeSchema>

export class ErpCoreError extends Error {
  readonly code: ErpCoreErrorCode
  readonly details: Readonly<Record<string, string>> | undefined

  constructor(code: ErpCoreErrorCode, message: string, details?: Readonly<Record<string, string>>) {
    super(message)
    this.name = 'ErpCoreError'
    this.code = code
    this.details = details
  }
}

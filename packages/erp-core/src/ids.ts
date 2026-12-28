import { z } from 'zod'
import { ErpCoreError } from './errors/error-codes.js'

const ERP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/
const ERP_NAMESPACE_PATTERN = /^[a-z][a-z0-9_]*$/
const ERP_KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/
const ERP_CONTRACT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/

export const erpIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(ERP_ID_PATTERN, 'ERP IDs must use stable URL-safe characters')
  .brand<'ErpId'>()

export type ErpId = z.infer<typeof erpIdSchema>

export const erpArtifactNamespaceSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(ERP_NAMESPACE_PATTERN, 'Artifact namespaces must use lowercase letters, numbers, and underscores')
  .brand<'ErpArtifactNamespace'>()

export type ErpArtifactNamespace = z.infer<typeof erpArtifactNamespaceSchema>

export const erpKindSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(ERP_KIND_PATTERN, 'ERP kinds must use lowercase dotted, dashed, or underscored names')
  .brand<'ErpKind'>()

export type ErpKind = z.infer<typeof erpKindSchema>

/** Stable versioned references such as `procurement.review_comparison@1`. */
export const erpContractRefSchema = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(ERP_CONTRACT_REF_PATTERN, 'ERP contract references must use stable URL-safe characters')
  .brand<'ErpContractRef'>()

export type ErpContractRef = z.infer<typeof erpContractRefSchema>

export const erpRevisionSchema = z.number().int().nonnegative()
export type ErpRevision = z.infer<typeof erpRevisionSchema>

export const erpTimestampSchema = z.string().datetime({ offset: true })
export type ErpTimestamp = z.infer<typeof erpTimestampSchema>

export const erpSchemaVersionSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[-a-z0-9]+\.v\d+$/)
  .brand<'ErpSchemaVersion'>()

export type ErpSchemaVersion = z.infer<typeof erpSchemaVersionSchema>

export function parseErpId(value: string): ErpId {
  return erpIdSchema.parse(value)
}

export function parseErpArtifactNamespace(value: string): ErpArtifactNamespace {
  return erpArtifactNamespaceSchema.parse(value)
}

export function parseErpKind(value: string): ErpKind {
  return erpKindSchema.parse(value)
}

/**
 * Checks optimistic concurrency before applying a domain command.
 */
export function assertErpRevision(expectedRevision: ErpRevision, actualRevision: ErpRevision): void {
  if (expectedRevision !== actualRevision) {
    throw new ErpCoreError('revision_conflict', 'ERP reference revision does not match the current revision', {
      expectedRevision: String(expectedRevision),
      actualRevision: String(actualRevision),
    })
  }
}

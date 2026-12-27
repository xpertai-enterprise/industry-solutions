import { z } from 'zod'
import { ERP_DOCUMENT_SCHEMA_VERSION as erpDocumentSchemaVersion } from '../version.js'
import { erpEntityRefSchema, type ErpEntityRef } from '../refs/entity-ref.js'
import { erpKindSchema, erpRevisionSchema } from '../ids.js'
import { erpLifecycleStatusSchema } from './lifecycle.js'

export const erpDocumentRefSchema = erpEntityRefSchema
  .extend({
    documentType: erpKindSchema,
    lifecycleStatus: erpLifecycleStatusSchema,
    domainStatus: z.string().trim().min(1).max(128).optional(),
    expectedRevision: erpRevisionSchema,
    schemaVersion: z.literal(erpDocumentSchemaVersion),
  })
  .strict()

export type ErpDocumentRef = ErpEntityRef & {
  documentType: z.infer<typeof erpKindSchema>
  lifecycleStatus: z.infer<typeof erpLifecycleStatusSchema>
  domainStatus?: string
  expectedRevision: z.infer<typeof erpRevisionSchema>
  schemaVersion: typeof erpDocumentSchemaVersion
}

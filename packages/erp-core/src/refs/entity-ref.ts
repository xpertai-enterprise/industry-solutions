import { z } from 'zod'
import {
  erpArtifactNamespaceSchema,
  erpIdSchema,
  erpKindSchema,
  erpRevisionSchema,
  type ErpArtifactNamespace,
  type ErpId,
  type ErpKind,
  type ErpRevision,
} from '../ids.js'
import { erpScopeSchema, type ErpScope } from '../scope.js'

export const erpEntityRefSchema = z
  .object({
    plugin: erpArtifactNamespaceSchema,
    kind: erpKindSchema,
    id: erpIdSchema,
    revision: erpRevisionSchema.optional(),
    displayNumber: z.string().trim().min(1).max(256).optional(),
    scope: erpScopeSchema,
  })
  .strict()

export type ErpEntityRef = z.infer<typeof erpEntityRefSchema>

export function createErpEntityRef(input: {
  plugin: ErpArtifactNamespace | string
  kind: ErpKind | string
  id: ErpId | string
  revision?: ErpRevision
  displayNumber?: string
  scope: ErpScope
}): ErpEntityRef {
  return erpEntityRefSchema.parse(input)
}

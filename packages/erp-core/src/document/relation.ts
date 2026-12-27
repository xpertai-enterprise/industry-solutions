import { z } from 'zod'
import { erpEntityRefSchema, type ErpEntityRef } from '../refs/entity-ref.js'
import { erpIdSchema, erpTimestampSchema } from '../ids.js'

export const erpDocumentRelationTypeSchema = z.enum([
  'source',
  'target',
  'derived_from',
  'settles',
  'reverses',
  'references',
  'related',
])

export type ErpDocumentRelationType = z.infer<typeof erpDocumentRelationTypeSchema>

export const erpDocumentRelationSchema = z
  .object({
    relationId: erpIdSchema,
    relation: erpDocumentRelationTypeSchema,
    from: erpEntityRefSchema,
    to: erpEntityRefSchema,
    createdAt: erpTimestampSchema,
  })
  .strict()

export type ErpDocumentRelation = z.infer<typeof erpDocumentRelationSchema>

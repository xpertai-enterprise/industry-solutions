import { z } from 'zod/v3'
import {
  DRAWING_NO_OBSERVATION_REASONS,
  DRAWING_PAGE_CROP_NAMES
} from './drawing-material.types'

const idSchema = z.string().trim().min(1).max(200)
const pathSchema = z.string().trim().min(1).max(4_096).refine(
  (value) => !value.toLocaleLowerCase().startsWith('data:') && !/^[A-Za-z0-9+/]{256,}={0,2}$/.test(value),
  { message: 'Pass a workspace file path, never base64 or a data URL.' }
)
const locationSchema = z.tuple([
  z.number().int().min(1),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().positive().max(1),
  z.number().positive().max(1),
  z.number().int().min(1).max(999)
]).superRefine((location, context) => {
  if (location[1] + location[3] > 1.000_001) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'x + width must be <= 1.', path: [3] })
  }
  if (location[2] + location[4] > 1.000_001) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'y + height must be <= 1.', path: [4] })
  }
})

const componentPathSchema = z.string().trim().regex(
  /^[a-z][a-z0-9_]*\[[1-9]\d*\]$/,
  'Use the canonical repeated-component form, for example segment[1] or connector[2].'
)

function compactPrintedText(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '')
}

const aggregateEvidenceAttributes = new Set([
  'wiring_sequence',
  'connector.wiring_sequence'
])

function aggregateValueIsGrounded(rawValue: string, evidenceText: string) {
  const evidence = compactPrintedText(evidenceText)
  const tokens = rawValue.normalize('NFKC').toLocaleLowerCase().match(/[a-z]+|\d+|[\p{Script=Han}]+/gu) ?? []
  return tokens.length > 1 && tokens.every((token) => evidence.includes(token))
}

function expectedSegmentLabel(componentPath: string | null) {
  const match = componentPath?.match(/^segment\[([1-5])\]$/)
  return match ? String.fromCharCode(64 + Number(match[1])) : null
}

const observationSchema = z.object({
  attributeCode: z.string().trim().min(1).max(200),
  rawValue: z.string().trim().min(1).max(4_000),
  evidenceText: z.string().trim().min(1).max(4_000),
  rawUnit: z.string().trim().min(1).max(80).nullable(),
  confidence: z.number().min(0).max(1),
  componentPath: componentPathSchema.nullable()
}).strict().superRefine((observation, context) => {
  const rawValue = compactPrintedText(observation.rawValue)
  const evidenceText = compactPrintedText(observation.evidenceText)
  const aggregateIsGrounded = aggregateEvidenceAttributes.has(observation.attributeCode) &&
    aggregateValueIsGrounded(observation.rawValue, observation.evidenceText)

  if (!evidenceText.includes(rawValue) && !aggregateIsGrounded) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'rawValue must be a literal printed substring of evidenceText. Registered sequence fields may aggregate multiple printed cells only when every token is grounded in evidenceText.',
      path: ['rawValue']
    })
  }

  if (observation.attributeCode === 'wire.supplier' && /^(?:有控|无控)$/.test(rawValue)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'wire.supplier must be an explicit supplier or manufacturer name; 有控/无控 belongs to control_mode.',
      path: ['rawValue']
    })
  }

  if (observation.attributeCode === 'segment.length') {
    const expectedLabel = expectedSegmentLabel(observation.componentPath)
    const labelledValue = expectedLabel
      ? new RegExp(`^${expectedLabel}(?:段)?(?:\\s*[:=：]\\s*|\\s+)`, 'i')
      : null
    if (!expectedLabel || !labelledValue?.test(observation.rawValue.normalize('NFKC').trim())) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: expectedLabel
          ? `segment.length rawValue must include the explicitly printed ${expectedLabel} label and value, for example ${expectedLabel}=30±2. If ${expectedLabel} is not printed beside the dimension, skip this target instead of inventing a segment.`
          : 'segment.length requires componentPath segment[1] through segment[5], corresponding to explicitly printed A through E labels.',
        path: ['rawValue']
      })
    }
  }
})

export const autonomousDrawingMaterialToolSchemas = {
  submit: z.object({ filePaths: z.array(pathSchema).min(1).max(10) }).strict(),
  waitRequest: z.object({ requestId: idSchema, cursor: idSchema }).strict(),
  profileExcelPreview: z.object({ filePath: pathSchema }).strict(),
  profileExcelApply: z.object({
    previewId: idSchema,
    changeSummary: z.string().trim().min(1).max(500)
  }).strict(),
  getRequest: z.object({
    requestId: idSchema,
    section: z.enum(['summary', 'items']).default('summary'),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(10).default(10)
  }).strict(),
  getRun: z.object({
    runId: idSchema,
    section: z.enum(['summary', 'characteristics', 'issues']).default('summary'),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(50).default(25)
  }).strict(),
  preparePage: z.object({
    runId: idSchema,
    page: z.number().int().min(1),
    sourcePath: pathSchema
  }).strict(),
  skip: z.object({
    runId: idSchema,
    page: z.number().int().min(1),
    evidence: z.string().trim().min(1).max(2_000)
  }).strict(),
  classify: z.object({
    runId: idSchema,
    materialNo: z.string().trim().min(1).max(240),
    categoryCode: z.string().trim().min(1).max(160),
    evidenceText: z.string().trim().min(1).max(2_000),
    location: locationSchema,
    confidence: z.number().min(0).max(1).default(0.95)
  }).strict(),
  saveObservation: z.object({
    runId: idSchema,
    crop: z.enum(DRAWING_PAGE_CROP_NAMES),
    observation: observationSchema,
    location: locationSchema
  }).strict(),
  recordEmptyCrop: z.object({
    runId: idSchema,
    crop: z.enum(DRAWING_PAGE_CROP_NAMES),
    reason: z.enum(DRAWING_NO_OBSERVATION_REASONS)
  }).strict(),
  finalize: z.object({ runId: idSchema }).strict(),
  reportFailure: z.object({
    runId: idSchema,
    errorCode: z.string().trim().min(1).max(120),
    errorMessage: z.string().trim().min(1).max(2_000)
  }).strict()
} as const

export type AutonomousDrawingObservationInput = z.infer<
  typeof autonomousDrawingMaterialToolSchemas.saveObservation
>['observation']

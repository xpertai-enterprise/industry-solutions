import { createHash, randomUUID } from 'node:crypto'
import { Injectable, Optional } from '@nestjs/common'
import { ModuleRef } from '@nestjs/core'
import type { TAgentMiddlewareMeta } from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  type AgentMiddleware,
  type IAgentMiddlewareContext,
  type IAgentMiddlewareStrategy,
  type PromiseOrValue,
  WorkspaceFilesRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import {
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_ICON,
  bomArtifactName
} from '../constants'
import { defineAgentTool } from '../define-agent-tool'
import { QuickQuotationSourceIntakeService } from '../quick-quotation/quick-quotation-source-intake.service'
import { QuickQuotationSourceMaterialBridgeService } from '../quick-quotation/quick-quotation-source-material-bridge.service'
import { createQuickQuotationSourceExtractionTools } from '../quick-quotation/quick-quotation-source.middleware'
import { DrawingExtractionService } from './drawing-extraction.service'
import { resolveDrawingCropPlan } from './drawing-extraction-plan'
import {
  analyzeDrawingAssemblyPartsLayout,
  analyzeDrawingPageOrientation,
  createDrawingOrientationContactSheet,
  createDrawingUprightArtifacts,
  DRAWING_PAGE_CROPS
} from './drawing-page-artifacts'
import {
  fitNormalizedEvidenceBox,
  mapDrawingCropBoxToUpright,
  type DrawingNormalizedBoxAdjustment
} from './drawing-coordinate'
import {
  DRAWING_NO_OBSERVATION_REASONS,
  DRAWING_PAGE_CROP_NAMES,
  DrawingScope,
  SaveDrawingClassificationInput,
  SaveDrawingPageOrientationInput,
  SaveDrawingObservationInput
} from './drawing-material.types'

const portableFileRefSchema = z.object({
  source: z.literal('platform.workspace.files'),
  filePath: z.string().min(1),
  workspacePath: z.string().min(1),
  catalog: z.enum(['projects', 'users', 'knowledges', 'skills', 'xperts']).optional().nullable(),
  scopeId: z.string().optional().nullable(),
  tenantId: z.string().optional().nullable(),
  userId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),
  xpertId: z.string().optional().nullable(),
  isolateByUser: z.boolean().optional().nullable(),
  originalName: z.string().optional().nullable(),
  name: z.string().optional().nullable(),
  mimeType: z.string().optional().nullable(),
  size: z.number().optional().nullable()
})

const runtimeFileSchema = z.object({
  path: z.string().optional(),
  filePath: z.string().optional(),
  workspacePath: z.string().optional(),
  originalName: z.string().optional(),
  name: z.string().optional(),
  mimeType: z.string().optional(),
  mimetype: z.string().optional(),
  size: z.number().int().positive().optional()
})

const beginSchema = z
  .object({
    file: runtimeFileSchema.optional(),
    fileRef: portableFileRefSchema.optional(),
    path: z.string().optional(),
    filePath: z.string().optional(),
    workspacePath: z.string().optional(),
    fileName: z.string().optional(),
    mimeType: z.string().optional(),
    materialNo: z.string().optional()
  })
  .refine((input) => Boolean(input.fileRef || input.file || input.path || input.filePath || input.workspacePath), {
    message: 'Provide a workspace file reference or path'
  })

const normalizedBoxSchema = z.object({
  x: z.number().min(0).max(1).describe('Left edge on the upright recognition page. It must also satisfy x + width <= 1.'),
  y: z.number().min(0).max(1).describe('Top edge on the upright recognition page. It must also satisfy y + height <= 1.'),
  width: z.number().positive().max(1).describe('Normalized evidence width. It must be > 0 and <= 1 - x.'),
  height: z.number().positive().max(1).describe('Normalized evidence height. It must be > 0 and <= 1 - y.')
})

const pageOrientationSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  page: z.number().int().positive(),
  recognitionRotation: z
    .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
    .describe('Clockwise degrees applied to the original full PDF page image so its title block and main text are upright.'),
  confidence: z.number().min(0).max(1),
  evidence: z.string().min(1).max(500).optional()
})

const preparePageImageSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  page: z.number().int().positive(),
  sourcePath: z.string().min(1).describe('Complete original page image workspacePath returned by parsed_file_page_images.')
})

const classifySchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  materialNo: z
    .string()
    .min(1)
    .describe('Exact material number visibly printed in the title crop, such as MATERIAL NO., PART CODE, 部品代码, 物料号 or 料号.'),
  categoryCode: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
  confidence: z.number().min(0).max(1),
  secondCandidateConfidence: z.number().min(0).max(1).optional(),
  candidates: z
    .array(
      z.object({
        categoryCode: z.string(),
        confidence: z.number().min(0).max(1).optional().default(0),
        name: z.string().optional(),
        version: z.string().optional(),
        classificationHints: z.array(z.string()).optional()
      })
    )
    .optional(),
  evidenceText: z.string().min(1),
  assemblyPartsLayout: z
    .enum(['stacked_left', 'single_right'])
    .optional()
    .describe(
      'For motor_assembly_bom only: stacked_left when the upright page contains two embedded drawings stacked on the left; single_right when it contains one embedded drawing whose parts table is on the right.'
    ),
  page: z.number().int().positive(),
  box: normalizedBoxSchema
})

const skipWithoutMaterialNumberSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  page: z.number().int().positive(),
  evidence: z
    .string()
    .min(1)
    .max(1000)
    .describe('Concise statement of which title block was inspected and that no material-number field or value is visibly printed.')
})

const rawValueSchema = z.union([z.string().min(1), z.number(), z.boolean()])
const optionalRawUnitSchema = z.union([z.string(), z.null()]).optional()

const observationSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  rawAttributeName: z.string().min(1),
  rawValue: rawValueSchema,
  rawUnit: optionalRawUnitSchema,
  evidenceText: z.string().min(1),
  page: z.number().int().positive().default(1),
  box: normalizedBoxSchema,
  region: z.string().min(1),
  method: z.enum(['vlm_transcription', 'vlm_semantic']).optional().default('vlm_transcription'),
  confidence: z.number().min(0).max(1).optional().default(0.8),
  attributeCode: z.string().optional(),
  componentPath: z
    .string()
    .regex(/^[a-z][a-z0-9_]*(?:\[[1-9]\d*\])?$/)
    .optional(),
  occurrenceIndex: z.number().int().positive().default(1),
  polarity: z.enum(['positive', 'negative', 'uncertain']).optional()
})

const cropNormalizedBoxSchema = z.object({
  x: z.number().min(0).max(1).describe('Left edge divided by the width of the currently viewed crop image.'),
  y: z.number().min(0).max(1).describe('Top edge divided by the height of the currently viewed crop image.'),
  width: z.number().positive().max(1).describe('Evidence width divided by the current crop image width.'),
  height: z.number().positive().max(1).describe('Evidence height divided by the current crop image height.')
})

const batchObservationSchema = z.object({
  rawAttributeName: z.string().min(1),
  rawValue: rawValueSchema,
  rawUnit: optionalRawUnitSchema,
  evidenceText: z.string().min(1),
  page: z.number().int().positive().default(1),
  box: cropNormalizedBoxSchema,
  method: z.enum(['vlm_transcription', 'vlm_semantic']).optional().default('vlm_transcription'),
  confidence: z.number().min(0).max(1).optional().default(0.8),
  attributeCode: z.string().optional(),
  componentPath: z.string().optional(),
  occurrenceIndex: z.number().int().positive().default(1),
  polarity: z.enum(['positive', 'negative', 'uncertain']).optional()
})

const batchObservationsSchema = z.array(batchObservationSchema).min(1).max(60)

const observationBatchSchema = z
  .object({
    documentId: z.string().uuid(),
    runId: z.string().uuid(),
    crop: z.enum(DRAWING_PAGE_CROP_NAMES),
    observations: batchObservationsSchema.describe(
      'Native JSON array only. Do not pass a JSON-encoded string. Use bom_record_drawing_crop_no_observations when the crop has no clear facts.'
    )
  })
  .superRefine((input, context) => {
    const validation = inspectCropEvidenceBoxes(input.crop, input.observations)
    validation.errors.forEach((issue) => {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: issue.path,
        message: issue.message
      })
    })
  })

const cropNoObservationsSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  crop: z.enum(DRAWING_PAGE_CROP_NAMES),
  reason: z
    .enum(DRAWING_NO_OBSERVATION_REASONS)
    .describe('Why this viewed crop has no clear observation: no_clear_evidence, target_not_present, crop_unreadable, or not_applicable.')
})

const finalizeSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  modelName: z.string().optional()
})

const failureSchema = z.object({
  documentId: z.string().uuid(),
  runId: z.string().uuid(),
  errorCode: z.string().min(1).max(120),
  errorMessage: z.string().min(1).max(2000)
})

@Injectable()
@AgentMiddlewareStrategy(BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME)
export class BomDrawingMaterialMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  constructor(
    private readonly extractionService: DrawingExtractionService,
    @Optional() private readonly moduleRef?: ModuleRef
  ) {}

  meta: TAgentMiddlewareMeta = {
    name: BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
    label: { en_US: 'Drawing Material', zh_Hans: '图纸物料特性提取' },
    description: {
      en_US: 'Classifies PDF drawings and saves evidence-backed material characteristics for human confirmation.',
      zh_Hans: '识别 PDF 图纸类别，逐条保存带证据的属性观察值，并生成待人工确认的物料特性。'
    },
    icon: { type: 'svg', value: BOM_ICON, color: '#0f766e' },
    features: [BOM_DRAWING_MATERIAL_FEATURE],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  createMiddleware(_options: Record<string, never>, context: IAgentMiddlewareContext): PromiseOrValue<AgentMiddleware> {
    const scope = scopeFromContext(context)
    const begin = defineAgentTool(
      async (input: z.infer<typeof beginSchema>) => {
        const workspaceFiles = requireWorkspaceFiles(context)
        const descriptor = input.fileRef ??
          input.file ?? {
            path: input.path,
            filePath: input.filePath,
            workspacePath: input.workspacePath,
            originalName: input.fileName,
            mimeType: input.mimeType
          }
        const file = await workspaceFiles.readRuntimeBuffer(descriptor)
        const fileName = input.fileName ?? file.reference.originalName ?? file.name
        const stored = await workspaceFiles.writeRuntimeBuffer({
          buffer: file.buffer,
          originalName: fileName,
          fileName,
          mimeType: input.mimeType ?? file.mimeType,
          size: file.size ?? file.buffer.length,
          folder: `files/drawing-material/${randomUUID()}`
        })
        const result = await this.extractionService.beginExtraction(
          {
            fileName,
            mimeType: input.mimeType ?? file.mimeType,
            size: file.size ?? file.buffer.length,
            materialNo: input.materialNo,
            fileRef: stored.reference,
            sha256: createHash('sha256').update(file.buffer).digest('hex')
          },
          scope
        )
        const classificationTargets =
          result.run.status === 'unsupported' ? [] : await this.extractionService.listClassificationTargets(scope)
        return JSON.stringify({
          message:
            result.run.status === 'unsupported'
              ? 'The source file was retained, but this CAD format is unsupported in the first release. Do not create observations.'
              : 'Drawing extraction run was created. Inspect every PDF page and call bom_set_drawing_page_orientation before classification.',
          documentId: result.document.id,
          runId: result.run.id,
          materialNo: result.document.materialNo,
          status: result.run.status,
          classificationTargets
        })
      },
      {
        name: bomArtifactName('begin_drawing_extraction'),
        description:
          'Create a drawing extraction run from a workspace file. Call first. PDF continues to classification; DXF/DWG is retained as unsupported with no guessed values.',
        schema: beginSchema,
        verboseParsingErrors: true
      }
    )

    const setPageOrientation = defineAgentTool(
      async (input: z.infer<typeof pageOrientationSchema>) => {
        const payload: SaveDrawingPageOrientationInput = {
          documentId: input.documentId,
          runId: input.runId,
          page: input.page,
          recognitionRotation: input.recognitionRotation,
          confidence: input.confidence,
          evidence: input.evidence
        }
        const run = await this.extractionService.savePageOrientation(payload, scope)
        return JSON.stringify({
          message:
            input.recognitionRotation === 0
              ? 'Page orientation was saved. Treat the complete page image you actually viewed as the upright recognition page.'
              : 'Page orientation was saved. Before classification, call bom_prepare_drawing_upright_artifacts with the complete original page path, then inspect its generated upright image. Do not continue from a mentally rotated image. Measure every later box on the physically viewed upright page; the backend will convert boxes back to the original PDF page.',
          documentId: input.documentId,
          runId: input.runId,
          page: input.page,
          recognitionRotation: input.recognitionRotation,
          coordinateSpace: 'recognition_page_normalized_0_1',
          status: run.status
        })
      },
      {
        name: bomArtifactName('set_drawing_page_orientation'),
        description:
          'Manually register a PDF page orientation only outside the managed extraction path. Managed jobs must use bom_prepare_drawing_orientation_candidates, which deterministically registers the landscape engineering-page rotation; they must not call this tool. Use 0 when already upright, 90 for sideways counter-clockwise, 180 for upside down, and 270 for sideways clockwise.',
        schema: pageOrientationSchema,
        verboseParsingErrors: true
      }
    )

    const prepareOrientationCandidates = defineAgentTool(
      async (input: z.infer<typeof preparePageImageSchema>) => {
        await this.extractionService.getRun(input.documentId, input.runId, scope)
        const workspaceFiles = requireWorkspaceFiles(context)
        const source = await workspaceFiles.readRuntimeBuffer(input.sourcePath)
        const analysis = await analyzeDrawingPageOrientation(source.buffer)
        await this.extractionService.savePageOrientation(
          {
            documentId: input.documentId,
            runId: input.runId,
            page: input.page,
            recognitionRotation: analysis.recognitionRotation,
            confidence: analysis.confidence,
            source: 'layout_heuristic',
            evidence: `Deterministic landscape-page analysis scores: ${JSON.stringify(analysis.scores)}`
          },
          scope
        )
        const buffer = await createDrawingOrientationContactSheet(source.buffer)
        const fileName = `page-${String(input.page).padStart(4, '0')}-${input.runId}-orientation-contact-sheet.png`
        const result = await workspaceFiles.writeRuntimeBuffer({
          buffer,
          originalName: fileName,
          fileName,
          folder: `drawing-material/${input.runId}`,
          mimeType: 'image/png',
          metadata: { documentId: input.documentId, runId: input.runId, page: input.page, kind: 'orientation_candidates' }
        })
        return JSON.stringify({
          message:
            'The landscape engineering-page orientation was deterministically registered and a four-panel contact sheet was generated for audit. Do not call bom_set_drawing_page_orientation in this managed job: vision models may auto-rotate text and choose the wrong panel. Continue directly with bom_prepare_drawing_upright_artifacts using the same original sourcePath, then inspect its physical upright artifact.',
          documentId: input.documentId,
          runId: input.runId,
          page: input.page,
          contactSheetPath: result.workspacePath,
          candidates: [0, 90, 180, 270],
          recognitionRotation: analysis.recognitionRotation,
          confidence: analysis.confidence,
          layoutScores: analysis.scores,
          orientationRegistered: true,
          requiredNextTool: bomArtifactName('prepare_drawing_upright_artifacts')
        })
      },
      {
        name: bomArtifactName('prepare_drawing_orientation_candidates'),
        description:
          'Deterministically register the landscape engineering-page rotation and generate a workspace-safe 2x2 contact sheet for audit. Managed jobs must accept the registered rotation and continue directly to bom_prepare_drawing_upright_artifacts; do not call the manual orientation tool because VLM image auto-rotation makes visual angle selection unreliable.',
        schema: preparePageImageSchema,
        verboseParsingErrors: true
      }
    )

    const prepareUprightArtifacts = defineAgentTool(
      async (input: z.infer<typeof preparePageImageSchema>) => {
        const run = await this.extractionService.getRun(input.documentId, input.runId, scope)
        const orientation = run.pageOrientations?.[String(input.page)]
        if (!orientation) throw new Error(`Page ${input.page} orientation is missing`)
        const workspaceFiles = requireWorkspaceFiles(context)
        const source = await workspaceFiles.readRuntimeBuffer(input.sourcePath)
        const artifacts = await createDrawingUprightArtifacts(source.buffer, orientation.recognitionRotation)
        const assemblyPartsLayout = await analyzeDrawingAssemblyPartsLayout(artifacts.upright)
        await this.extractionService.savePageAssemblyPartsLayout(
          input.documentId,
          input.runId,
          input.page,
          scope,
          assemblyPartsLayout
        )
        const pagePrefix = `page-${String(input.page).padStart(4, '0')}-${input.runId}`
        const folder = `drawing-material/${input.runId}`
        const uprightName = `${pagePrefix}-upright.png`
        const upright = await workspaceFiles.writeRuntimeBuffer({
          buffer: artifacts.upright,
          originalName: uprightName,
          fileName: uprightName,
          folder,
          mimeType: 'image/png',
          metadata: {
            documentId: input.documentId,
            runId: input.runId,
            page: input.page,
            kind: 'upright',
            recognitionRotation: orientation.recognitionRotation
          }
        })
        const cropEntries = await Promise.all(
          Object.entries(artifacts.crops).map(async ([name, crop]) => {
            const fileName = `${pagePrefix}-${name}-crop-2x.png`
            const result = await workspaceFiles.writeRuntimeBuffer({
              buffer: crop.buffer,
              originalName: fileName,
              fileName,
              folder,
              mimeType: 'image/png',
              metadata: {
                documentId: input.documentId,
                runId: input.runId,
                page: input.page,
                kind: `${name}_crop`,
                bounds: crop.bounds,
                recognitionRotation: orientation.recognitionRotation
              }
            })
            // Keep full-page crop bounds internal. Exposing them to the model makes it
            // tempting to copy those values into the crop-local evidence box.
            return [name, { path: result.workspacePath }] as const
          })
        )
        return JSON.stringify({
          message:
            'The plugin created one isolated upright page and run-isolated local-coordinate crops, and deterministically detected the motor assembly table layout in assemblyPartsLayout. Inspect uprightPath once, then inspect only crops.title.path. First verify that the title crop contains a clearly printed material number (for example MATERIAL NO., PART CODE, 部品代码, 物料号 or 料号). If none exists, immediately call bom_skip_drawing_without_material_number and stop; do not classify or inspect attribute crops. If it exists, pass the exact printed value as materialNo to bom_classify_drawing_material. The backend will use the detected assemblyPartsLayout and ignore a conflicting model hint. After classification, follow its category-specific crop plan. Shock rings and lead-wire assemblies use title, requirements, geometry. Motor assembly stacked_left uses assembly_parts_top and assembly_parts_bottom; single_right uses assembly_parts_right. Immediately batch-save each viewed crop before viewing the next one. If a crop contains no clear target fact, call bom_record_drawing_crop_no_observations with a reason instead of inventing evidence. The image currently shown by view_image is a new local coordinate plane: its left/top is 0 and right/bottom is 1. Measure each printed value in that image. Never copy a crop window, whole-image boundary, or coordinates from a previous image into observation.box. Prefer a tight box for each printed value. One printed cell or line may support multiple semantic attributes; a shared box is accepted and reported as a non-blocking validation warning when the fields are not obvious aliases. A shared whole-table or whole-image box is still rejected. The plugin keeps crop placement private and maps each local box back to the complete upright page.',
          documentId: input.documentId,
          runId: input.runId,
          page: input.page,
          recognitionRotation: orientation.recognitionRotation,
          assemblyPartsLayout,
          uprightPath: upright.workspacePath,
          uprightSize: { width: artifacts.width, height: artifacts.height },
          crops: Object.fromEntries(cropEntries),
          cropPaths: cropEntries.map(([, crop]) => crop.path)
        })
      },
      {
        name: bomArtifactName('prepare_drawing_upright_artifacts'),
        description:
          'After page orientation is registered, physically rotate the original page and create run-isolated upright and detail crops. Inspect title first. A visible material number is the hard gate: skip the run with bom_skip_drawing_without_material_number when absent; otherwise classify with the exact printed materialNo, then follow the returned crop plan.',
        schema: preparePageImageSchema,
        verboseParsingErrors: true
      }
    )

    const skipWithoutMaterialNumber = defineAgentTool(
      async (input: z.infer<typeof skipWithoutMaterialNumberSchema>) => {
        const run = await this.extractionService.skipWithoutMaterialNumber(
          input.documentId,
          input.runId,
          scope,
          input.evidence
        )
        return JSON.stringify({
          message:
            'No material number was found. This run was skipped successfully. Stop now: do not classify the drawing, inspect other crops, save observations, or finalize.',
          documentId: input.documentId,
          runId: input.runId,
          page: input.page,
          status: run.status,
          reason: 'material_number_missing',
          characteristicCount: 0
        })
      },
      {
        name: bomArtifactName('skip_drawing_without_material_number'),
        description:
          'End a PDF extraction as skipped when the physically viewed upright title crop contains no clearly printed material-number field/value. Call immediately after the title view and stop. This is a successful business skip, not a failure; it creates no observations or material characteristics.',
        schema: skipWithoutMaterialNumberSchema,
        verboseParsingErrors: true
      }
    )

    const classify = defineAgentTool(
      async (input: z.infer<typeof classifySchema>) => {
        const boxFit = fitNormalizedEvidenceBox(input.box)
        const categoryCode = resolveClassificationCategory(input)
        const detectedAssemblyPartsLayout =
          categoryCode === 'motor_assembly_bom'
            ? (
                await this.extractionService.getRun(input.documentId, input.runId, scope)
              ).pageOrientations?.[String(input.page)]?.assemblyPartsLayout
            : undefined
        const payload: SaveDrawingClassificationInput = {
          documentId: input.documentId ?? '',
          runId: input.runId ?? '',
          materialNo: input.materialNo ?? '',
          categoryCode,
          confidence: input.confidence ?? 0,
          secondCandidateConfidence: input.secondCandidateConfidence,
          candidates: input.candidates?.map((candidate) => ({
            categoryCode: candidate.categoryCode ?? '',
            confidence: candidate.confidence ?? 0
          })),
          evidenceText: input.evidenceText ?? '',
          page: input.page ?? 1,
          box: boxFit.box
        }
        const result = await this.extractionService.saveClassification(payload, scope)
        const effectiveAssemblyPartsLayout =
          result.run.categoryCode === 'motor_assembly_bom'
            ? detectedAssemblyPartsLayout ?? input.assemblyPartsLayout
            : undefined
        return JSON.stringify({
          message:
            result.run.status === 'needs_review'
              ? 'Classification is ambiguous and requires human review. Do not save attribute observations for this run.'
              : classificationExtractionInstructions(result.run.categoryCode, effectiveAssemblyPartsLayout),
          documentId: result.run.documentId,
          runId: result.run.id,
          categoryCode: result.run.categoryCode,
          registryVersion: result.run.registryVersion,
          status: result.run.status,
          assemblyPartsLayout: effectiveAssemblyPartsLayout,
          targets: result.targets,
          boxAdjustment: boxFit.adjustment
        })
      },
      {
        name: bomArtifactName('classify_drawing_material'),
        description:
          'Classify only after orientation registration, viewing the full upright page, and verifying a clearly printed material number in the title crop. Pass its exact printed value as materialNo; never use the filename or invent a number. If the title has no material number, call bom_skip_drawing_without_material_number instead and stop. Set categoryCode to the selected active category; if omitted, the plugin safely uses candidates[0].categoryCode. For motor_assembly_bom the backend uses the deterministic layout detected while preparing upright artifacts and ignores a conflicting model hint. Measure the normalized evidence box on the physically viewed upright page. The box must satisfy x + width <= 1 and y + height <= 1. Minor boundary overflow is shifted inside while preserving size and reported as boxAdjustment; a larger overflow returns exact correction limits and must not be retried unchanged. On success, this returns the category-specific ontology target list and exact crop plan. Every target may include preciseLocation and imageLookupMethod; treat both as attribute-specific prompt context immediately before choosing and viewing its image crop.',
        schema: classifySchema,
        verboseParsingErrors: true
      }
    )

    const upsertObservation = defineAgentTool(
      async (input: z.infer<typeof observationSchema>) => {
        const boxFit = fitNormalizedEvidenceBox(input.box)
        const payload: SaveDrawingObservationInput = {
          documentId: input.documentId ?? '',
          runId: input.runId ?? '',
          rawAttributeName: input.rawAttributeName ?? '',
          rawValue: String(input.rawValue ?? ''),
          rawUnit: normalizeRawUnit(input.rawUnit),
          evidenceText: input.evidenceText ?? '',
          page: input.page ?? 1,
          box: boxFit.box,
          region: input.region ?? '',
          method: input.method ?? 'vlm_transcription',
          confidence: input.confidence ?? 0,
          attributeCode: resolveObservationAttributeCode(input.attributeCode, input.rawAttributeName),
          componentPath: input.componentPath,
          occurrenceIndex: input.occurrenceIndex ?? 1,
          polarity: input.polarity
        }
        const observation = await this.extractionService.upsertObservation(payload, scope)
        const document = await this.extractionService.getDocument(input.documentId, scope)
        return JSON.stringify({
          message:
            boxFit.adjustment
              ? describeBoxAdjustment(boxFit.adjustment)
              : 'One drawing attribute observation was saved. Continue sequentially or finalize after all target regions are inspected.',
          documentId: input.documentId,
          runId: input.runId,
          materialNo: document.materialNo,
          observationId: observation.id,
          attributeCode: observation.attributeCode,
          mappingStatus: observation.mappingStatus,
          boxAdjustment: boxFit.adjustment
        })
      },
      {
        name: bomArtifactName('upsert_drawing_attribute_observation'),
        description:
          'Save exactly one drawing observation after orientation registration, physically viewing the full upright page artifact, zoomed inspection of the relevant title/requirements/geometry crop, and successful classification. A crop may be used to transcribe small text, but its box must be transformed back to complete upright-page normalized coordinates before submission; never submit crop-local coordinates. The box must satisfy x + width <= 1 and y + height <= 1. For example, y=0.99 and height=0.03 has bottom=1.02 and is out of bounds. Minor boundary overflow is shifted inside while preserving size and reported as boxAdjustment; a larger overflow returns exact correction limits and must not be retried unchanged. Never use a sideways page or mental rotation. The backend converts the full-page box to the original PDF page. Evidence text, page, region, true VLM method, confidence, component path and occurrence index are mandatory. Never label VLM output as OCR.',
        schema: observationSchema,
        verboseParsingErrors: true
      }
    )

    const upsertObservations = defineAgentTool(
      async (input: z.infer<typeof observationBatchSchema>) => {
        const saved: { observationId?: string; attributeCode?: string; mappingStatus?: string }[] = []
        const validation = inspectCropEvidenceBoxes(input.crop, input.observations)
        assertCropEvidenceBoxes(input.crop, input.observations, validation)
        for (const observation of input.observations) {
          const box = mapDrawingCropBoxToUpright(observation.box, input.crop)
          const observationEntity = await this.extractionService.upsertObservation(
            {
              documentId: input.documentId,
              runId: input.runId,
              rawAttributeName: observation.rawAttributeName,
              rawValue: String(observation.rawValue),
              rawUnit: normalizeRawUnit(observation.rawUnit),
              evidenceText: observation.evidenceText,
              page: observation.page,
              box,
              region: batchObservationRegion(input.crop),
              method: observation.method,
              confidence: observation.confidence,
              attributeCode: resolveObservationAttributeCode(observation.attributeCode, observation.rawAttributeName),
              componentPath: normalizeComponentPath(observation.componentPath),
              occurrenceIndex: observation.occurrenceIndex,
              polarity: observation.polarity
            },
            scope
          )
          saved.push({
            observationId: observationEntity.id,
            attributeCode: observationEntity.attributeCode,
            mappingStatus: observationEntity.mappingStatus
          })
        }
        const inspection = await this.extractionService.recordCropInspection(
          input.documentId,
          input.runId,
          scope,
          {
            crop: input.crop,
            outcome: 'observations_saved',
            observationCount: saved.length,
            noObservationReason: undefined
          }
        )
        const nextAction = input.crop === 'geometry_structure' ? 'finalize_extraction' : 'inspect_next_crop'
        return JSON.stringify({
          message: validation.warnings.length
            ? `The ${input.crop} crop observations were saved with ${validation.warnings.length} non-blocking evidence-sharing warning(s). Do not retry this successful call; review the warnings during human verification.`
            : `The ${input.crop} crop observations were mapped to the complete upright page and saved. Continue with the next crop, or finalize after all required crops have been inspected.`,
          documentId: input.documentId,
          runId: input.runId,
          crop: input.crop,
          outcome: 'observations_saved',
          count: saved.length,
          observations: saved,
          validation,
          noObservationReason: inspection.noObservationReason,
          inspectedAt: inspection.inspectedAt,
          nextAction
        })
      },
      {
        name: bomArtifactName('upsert_drawing_attribute_observations'),
        description:
          'Immediately after viewing exactly one crop, save that crop’s clear observations. observations must be a native JSON array with at least one item; never pass a JSON-encoded string and never pass observations=[] to this tool. If the crop has no clear fact, call bom_record_drawing_crop_no_observations instead. Keep each observation small: rawAttributeName, rawValue, evidenceText and box are the core fields. Multiple observations are allowed when they all come from this one crop. Never invent an observation to satisfy the tool. Omit rawUnit or set it to null when the printed fact has no unit; null is accepted. method defaults to vlm_transcription and confidence defaults to 0.8 when omitted. When rawAttributeName is already a registered code such as wire.supplier, material_name or drawing_no, attributeCode may be omitted. Treat the currently viewed crop as a new coordinate plane whose left/top is 0 and right/bottom is 1. Every box must be measured in that image and should tightly enclose the supporting printed value. Never copy a crop window, whole-image boundary, or coordinates from a previous image into observation.box. A single printed cell or line may legitimately support multiple attributes, so shared evidence boxes are accepted. Reuse of the same box for unrelated fields is returned as a non-blocking warning for later human review, not as a failed tool call. Use title for title fields; requirements for textual requirements; geometry_section only for the center-bore/ID inner diameter; geometry_height only for linear total height (never φ/Ø or a value marked °); geometry_outline only for the diameter leader ending on the largest outermost contour/OD; geometry_structure for hole/rib existence. Text containing a GB/ISO standard number belongs to tolerance_standard (raw name 公差标准), not the numeric general_tolerance field. Parameter validation reports every detectable issue in one list; fix all listed errors before retrying once. The plugin maps boxes to the complete upright page. Never guess or label VLM output as OCR.',
        schema: observationBatchSchema,
        verboseParsingErrors: true
      }
    )

    const recordNoObservations = defineAgentTool(
      async (input: z.infer<typeof cropNoObservationsSchema>) => {
        const inspection = await this.extractionService.recordCropInspection(
          input.documentId,
          input.runId,
          scope,
          {
            crop: input.crop,
            outcome: 'no_clear_observations',
            observationCount: 0,
            noObservationReason: input.reason
          }
        )
        const nextAction = input.crop === 'geometry_structure' ? 'finalize_extraction' : 'inspect_next_crop'
        return JSON.stringify({
          message: `The ${input.crop} crop was recorded as inspected with no clear observations (${input.reason}). Do not invent evidence. Continue with the next crop, or finalize after all required crops have been inspected.`,
          documentId: input.documentId,
          runId: input.runId,
          crop: input.crop,
          outcome: 'no_clear_observations',
          count: 0,
          noObservationReason: inspection.noObservationReason,
          inspectedAt: inspection.inspectedAt,
          nextAction
        })
      },
      {
        name: bomArtifactName('record_drawing_crop_no_observations'),
        description:
          'Immediately after viewing exactly one crop, call this tool when the crop has no clear target fact to save. Do not call bom_upsert_drawing_attribute_observations with an empty array. Choose reason=no_clear_evidence when text or dimensions are present but unreadable, target_not_present when this crop clearly lacks the target, crop_unreadable when the crop image itself cannot be inspected, or not_applicable when this crop is not applicable to the current classified material. This records a successful empty crop inspection; never invent observations to avoid using this tool.',
        schema: cropNoObservationsSchema,
        verboseParsingErrors: true
      }
    )

    const finalize = defineAgentTool(
      async (input: z.infer<typeof finalizeSchema>) => {
        const result = await this.extractionService.finalize(input.documentId, input.runId, scope, input.modelName)
        const document = await this.extractionService.getDocument(input.documentId, scope)
        return JSON.stringify({
          message:
            'Drawing observations were normalized and validated. Validated values still require one batch human confirmation before publication.',
          documentId: input.documentId,
          runId: input.runId,
          materialNo: document.materialNo,
          status: result.run.status,
          characteristicCount: result.characteristicCount,
          issueCount: result.issueCount
        })
      },
      {
        name: bomArtifactName('finalize_drawing_extraction'),
        description:
          'Finalize only after successful classification and after all observations have been saved. Runs controlled normalization, conflicts, derivations and cross-attribute validation.',
        schema: finalizeSchema,
        verboseParsingErrors: true
      }
    )

    const failure = defineAgentTool(
      async (input: z.infer<typeof failureSchema>) => {
        const run = await this.extractionService.reportFailure(
          input.documentId,
          input.runId,
          scope,
          input.errorCode,
          input.errorMessage
        )
        const document = await this.extractionService.getDocument(input.documentId, scope)
        return JSON.stringify({
          message: 'Drawing extraction failure was recorded without deleting saved evidence.',
          documentId: input.documentId,
          runId: input.runId,
          materialNo: document.materialNo,
          status: run.status
        })
      },
      {
        name: bomArtifactName('report_drawing_extraction_failure'),
        description:
          'Persist a structured failure when the drawing cannot be read or a complete extraction cannot be produced. Previously saved evidence remains available.',
        schema: failureSchema,
        verboseParsingErrors: true
      }
    )

    const tools: NonNullable<AgentMiddleware['tools']> = [
      begin,
      prepareOrientationCandidates,
      setPageOrientation,
      prepareUprightArtifacts,
      skipWithoutMaterialNumber,
      classify,
      upsertObservations,
      recordNoObservations,
      upsertObservation,
      finalize,
      failure
    ]
    // Existing drawing assistants already have this middleware attached. Resolve
    // the quick-quotation source service from the application graph so a plugin
    // refresh can add image-source tools without forcing users to recreate the
    // assistant from its updated template.
    try {
      const sourceIntake = this.moduleRef?.get(QuickQuotationSourceIntakeService, { strict: false })
      const sourceMaterialBridge = this.moduleRef?.get(QuickQuotationSourceMaterialBridgeService, { strict: false })
      if (sourceIntake && sourceMaterialBridge) {
        tools.push(...createQuickQuotationSourceExtractionTools(sourceMaterialBridge, sourceIntake, scope))
      }
    } catch {
      // Drawing extraction remains available when the optional quotation module
      // is not installed in a reduced test/runtime graph.
    }

    return {
      name: BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
      tools
    }
  }
}

function scopeFromContext(context: IAgentMiddlewareContext): DrawingScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? undefined,
    userId: context.userId,
    workspaceId: context.workspaceId,
    projectId: context.projectId,
    xpertId: context.xpertId
  }
}

function requireWorkspaceFiles(context: IAgentMiddlewareContext) {
  const capabilities = context.runtime.capabilities
  if (!capabilities) throw new Error('Agent runtime capabilities are unavailable')
  return capabilities.require(WorkspaceFilesRuntimeCapability)
}

function classificationExtractionInstructions(
  categoryCode?: string | null,
  assemblyPartsLayout?: 'stacked_left' | 'single_right'
): string {
  const common =
    'Each returned target may include preciseLocation and imageLookupMethod. Before viewing an image for that attribute, use both fields as attribute-specific prompt context to choose the crop and bind the printed value; they guide where and how to look but never replace visible evidence. View one crop and immediately either batch-save that same crop with bom_upsert_drawing_attribute_observations or record the empty inspection with bom_record_drawing_crop_no_observations before viewing the next crop. If no clear target fact exists, use bom_record_drawing_crop_no_observations with a reason; never pass observations=[] to the upsert tool and never fabricate a value. Prefer one tight evidence box per printed value. A single printed cell or line may support multiple semantic attributes, so shared evidence boxes are accepted and unrelated sharing is returned only as a non-blocking review warning. A GB/ISO standard-number requirement is tolerance_standard, not numeric general_tolerance. Do not insert another tool or explanatory text between a crop view and its crop-recording tool call.'
  if (categoryCode === 'lead_wire_assembly') {
    const plan = resolveDrawingCropPlan(categoryCode).join(', ')
    return `Classification was saved as lead_wire_assembly. Process exactly these crops in order: ${plan}. Autonomous output is deliberately limited to the evidence-safe targets returned by classification: title fields, the No.1 UL/AWG wire.specification row, wiring_sequence, RoHS, tolerance_standard, and the root wire.total_length. Dense parts-table component fields and free-text requirement fields such as connector, terminal, cable tie, sleeve, rubber band, segment, control mode, supplier, notes and wire.special_requirement are excluded until a structured table/OCR verifier is available. Never submit a field whose code is absent from targets. In title, capture only explicit title-block fields. In lead_parts_rows_1_3, wire.specification must come only from the printed No.1 wire row, contain a UL style plus AWG size, and bind only to segment[1]; rows 2-3 are other component rows and must not inherit the No.1 value. If no returned target is visible in lead_parts_rows_4_6, record that crop as empty instead of relabeling terminals or sleeves as wire.specification. In lead_wiring, transcribe the printed terminal positions and wire colors in order for the root wiring_sequence. In requirements, capture only returned RoHS and tolerance-standard targets. In geometry, capture only the unambiguous root wire.total_length with componentPath=null, and evidenceText must explicitly identify it as 总长、全长、overall length or total length; do not save or overwrite it with A-E/local dimensions. ${common}`
  }
  if (categoryCode === 'motor_assembly_bom') {
    const plan = assemblyPartsLayout
      ? resolveDrawingCropPlan(categoryCode, assemblyPartsLayout).join(', ')
        : 'title, then choose either assembly_parts_top plus assembly_parts_bottom for a stacked-left layout, or assembly_parts_right for a single-right layout'
    const pathRule = assemblyPartsLayout === 'stacked_left'
      ? 'Use componentPath bom_item[1] through bom_item[99] for assembly_parts_top and bom_item[101] through bom_item[199] for assembly_parts_bottom so row numbers that restart in separate embedded drawings never collide.'
      : 'Use componentPath bom_item[1] through bom_item[99] for assembly_parts_right. Do not inspect or save the stacked-left crops for the same run.'
    return `Classification was saved as motor_assembly_bom. Process exactly this layout-specific crop plan: ${plan}. In title, capture the outer drawing number, model or product name and any clearly printed rated data. In each selected assembly-parts crop, transcribe every clearly readable PARTS/BOM table row as one bom_item observation with a compact JSON rawValue containing only the printed fields: itemNo, partNo, name, quantity, material, specification and remark. Use attributeCode=bom_item. Give every row its own tight evidence box. ${pathRule} Do not transcribe the same visible table row from two overlapping crops. Omit unreadable JSON properties rather than guessing them. At most 60 BOM rows may be submitted in one batch. ${common}`
  }
  const plan = resolveDrawingCropPlan(categoryCode).join(', ')
  return `Classification was saved${categoryCode ? ` as ${categoryCode}` : ''}. Process exactly these crops in order: ${plan}. In title, capture the common title-block fields and material facts. In requirements, capture hardness, hardness scale, aging, RoHS, tolerance standard, surface requirements and notes. In geometry, capture only dimensions and structural facts whose dimension arrows, extension lines or explicit labels make their meaning unambiguous: center-bore ID is inner_diameter, the largest complete outside contour is outer_diameter, overall axial thickness is total_height, and intermediate step dimensions use the corresponding secondary fields. Record has_hole or has_rib only from visible geometry, not from a filename or category assumption. Do not substitute an adjacent diameter, angle, radius, local wall thickness or requirement-table limit for one of these dimensions. ${common}`
}

export function resolveClassificationCategory(input: z.infer<typeof classifySchema>): string {
  const candidates = input.candidates ?? []
  const evidence = normalizeClassificationText(input.evidenceText)
  const evidenceMatches = candidates
    .map((candidate) => {
      const terms = [candidate.name, ...(candidate.classificationHints ?? [])]
        .map((term) => normalizeClassificationText(term ?? ''))
        .filter((term) => term.length >= 2)
      const termScores = terms.map((term) => classificationTermScore(evidence, term)).filter((score) => score > 0)
      return {
        categoryCode: candidate.categoryCode,
        confidence: candidate.confidence,
        matchedLength: termScores.reduce((total, score) => total + score, 0),
        matchedCount: termScores.length
      }
    })
    .filter((candidate) => candidate.matchedCount > 0)
    .sort(
      (left, right) =>
        right.matchedLength - left.matchedLength ||
        right.matchedCount - left.matchedCount ||
        right.confidence - left.confidence ||
        left.categoryCode.localeCompare(right.categoryCode)
    )

  if (evidenceMatches[0]) return evidenceMatches[0].categoryCode
  if (input.categoryCode) return input.categoryCode
  return [...candidates].sort(
    (left, right) => right.confidence - left.confidence || left.categoryCode.localeCompare(right.categoryCode)
  )[0]?.categoryCode ?? ''
}

function normalizeClassificationText(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function classificationTermScore(evidence: string, term: string): number {
  if (evidence.includes(term)) return term.length * 4
  for (let length = term.length - 1; length >= 2; length -= 1) {
    for (let start = 0; start + length <= term.length; start += 1) {
      if (evidence.includes(term.slice(start, start + length))) return length
    }
  }
  return 0
}

function batchObservationRegion(crop: keyof typeof DRAWING_PAGE_CROPS): string {
  return crop.startsWith('geometry') ? 'geometry' : crop
}

function describeBoxAdjustment(adjustment: DrawingNormalizedBoxAdjustment): string {
  const original = adjustment.original
  const adjusted = adjustment.adjusted
  return `One drawing attribute observation was saved after automatically shifting a minor ${adjustment.shiftedEdges.join(' and ')}-edge overflow inside the normalized page while preserving its size. Submitted box: x=${original.x}, y=${original.y}, width=${original.width}, height=${original.height}. Saved box: x=${adjusted.x}, y=${adjusted.y}, width=${adjusted.width}, height=${adjusted.height}. Use the saved boundary constraints for later observations; do not repeat the overflowing coordinates.`
}

export function assertCropEvidenceBoxes(
  crop: keyof typeof DRAWING_PAGE_CROPS,
  observations: z.infer<typeof batchObservationsSchema>,
  validation = inspectCropEvidenceBoxes(crop, observations)
): void {
  if (!validation.errors.length) return
  throw new Error(
    JSON.stringify(
      {
        code: 'drawing_observation_batch_validation_failed',
        message: `Found ${validation.errors.length} invalid evidence box issue(s). Fix every item in errors, then retry the complete batch once.`,
        errors: validation.errors,
        warnings: validation.warnings
      },
      null,
      2
    )
  )
}

export type CropEvidenceBoxValidationIssue = {
  code: 'crop_window_bounds_reused' | 'shared_evidence_box' | 'shared_evidence_value_mismatch'
  severity: 'error' | 'warning'
  path: Array<string | number>
  observationIndexes: number[]
  fields: string[]
  message: string
}

export type CropEvidenceBoxValidation = {
  errors: CropEvidenceBoxValidationIssue[]
  warnings: CropEvidenceBoxValidationIssue[]
}

/**
 * Inspect the complete batch before persistence so an Agent receives every
 * detectable correction in one response. Shared evidence is provenance, not
 * proof that two semantic fields are identical, so it is advisory only.
 */
export function inspectCropEvidenceBoxes(
  crop: keyof typeof DRAWING_PAGE_CROPS,
  observations: z.infer<typeof batchObservationsSchema>
): CropEvidenceBoxValidation {
  const errors: CropEvidenceBoxValidationIssue[] = []
  const warnings: CropEvidenceBoxValidationIssue[] = []
  const cropBounds = DRAWING_PAGE_CROPS[crop]
  observations.forEach((observation, observationIndex) => {
    const values = [observation.box.x, observation.box.y, observation.box.width, observation.box.height]
    if (values.every((value, index) => Math.abs(value - cropBounds[index]) < 0.000_1)) {
      const field = observation.attributeCode ?? observation.rawAttributeName
      errors.push({
        code: 'crop_window_bounds_reused',
        severity: 'error',
        path: ['observations', observationIndex, 'box'],
        observationIndexes: [observationIndex],
        fields: [field],
        message: `Observation ${observationIndex} field '${field}' copied the ${crop} crop window's full-page bounds into box. Re-open the ${crop} image and measure a tight box around the printed value in that viewed image's own [0,1] coordinate plane (left/top=0, right/bottom=1).`
      })
    }
  })

  const boxes = new Map<string, Array<{ observation: z.infer<typeof batchObservationsSchema>[number]; index: number }>>()
  observations.forEach((observation, index) => {
    const key = [observation.box.x, observation.box.y, observation.box.width, observation.box.height]
      .map((value) => value.toFixed(6))
      .join(':')
    const group = boxes.get(key) ?? []
    group.push({ observation, index })
    boxes.set(key, group)
  })

  for (const group of boxes.values()) {
    if (group.length < 2) continue
    const fields = [...new Set(group.map(({ observation }) => observation.attributeCode ?? observation.rawAttributeName))]
    if (fields.length < 2) continue
    const disallowedPair = firstAdvisoryEvidenceSharingPair(crop, group)
    if (!disallowedPair) continue
    const [left, right, reason] = disallowedPair
    warnings.push({
      code: reason === 'controlled_alias_value_mismatch' ? 'shared_evidence_value_mismatch' : 'shared_evidence_box',
      severity: 'warning',
      path: ['observations', right.index, 'box'],
      observationIndexes: group.map(({ index }) => index),
      fields,
      message: describeSharedEvidenceBoxWarning(
        crop,
        left.observation.attributeCode ?? left.observation.rawAttributeName,
        right.observation.attributeCode ?? right.observation.rawAttributeName,
        reason
      )
    })
  }

  return { errors, warnings }
}

type EvidenceBoxSharingEvaluation =
  | { allowed: true }
  | { allowed: false; reason: 'not_controlled_alias' | 'controlled_alias_value_mismatch' }

function evaluateEvidenceBoxSharing(
  crop: keyof typeof DRAWING_PAGE_CROPS,
  leftObservation: z.infer<typeof batchObservationsSchema>[number],
  rightObservation: z.infer<typeof batchObservationsSchema>[number]
): EvidenceBoxSharingEvaluation {
  const left = leftObservation.attributeCode ?? leftObservation.rawAttributeName
  const right = rightObservation.attributeCode ?? rightObservation.rawAttributeName
  const pair = new Set([left, right])
  if (crop === 'title') {
    const aliases = new Set([normalizeTitleSharedEvidenceField(left), normalizeTitleSharedEvidenceField(right)])
    const controlledAlias =
      (aliases.size === 2 && aliases.has('drawing_no') && aliases.has('material_no')) ||
      (aliases.size === 2 && aliases.has('material_name') && aliases.has('material_description'))
    if (controlledAlias) {
      return normalizeSharedEvidenceValue(leftObservation.rawValue) ===
        normalizeSharedEvidenceValue(rightObservation.rawValue)
        ? { allowed: true }
        : { allowed: false, reason: 'controlled_alias_value_mismatch' }
    }
  }
  if (crop === 'requirements') {
    if (pair.size === 2 && pair.has('hardness') && pair.has('hardness_scale')) {
      return { allowed: true }
    }
  }
  if (crop === 'geometry_structure') {
    if (pair.size === 2 && pair.has('has_hole') && pair.has('has_rib')) {
      return { allowed: true }
    }
  }
  return { allowed: false, reason: 'not_controlled_alias' }
}

function firstAdvisoryEvidenceSharingPair(
  crop: keyof typeof DRAWING_PAGE_CROPS,
  group: Array<{ observation: z.infer<typeof batchObservationsSchema>[number]; index: number }>
): [
  (typeof group)[number],
  (typeof group)[number],
  'not_controlled_alias' | 'controlled_alias_value_mismatch'
] | undefined {
  for (let leftIndex = 0; leftIndex < group.length - 1; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < group.length; rightIndex += 1) {
      const left = group[leftIndex]
      const right = group[rightIndex]
      if (!left || !right) continue
      const sharing = evaluateEvidenceBoxSharing(crop, left.observation, right.observation)
      if (!sharing.allowed) return [left, right, sharing.reason]
    }
  }
  return undefined
}

function describeSharedEvidenceBoxWarning(
  crop: keyof typeof DRAWING_PAGE_CROPS,
  previousField: string,
  field: string,
  reason: 'not_controlled_alias' | 'controlled_alias_value_mismatch'
): string {
  if (reason === 'controlled_alias_value_mismatch') {
    return `Fields '${previousField}' and '${field}' share one evidence box in the ${crop} crop but submitted different raw values. This batch was accepted because one printed region may support multiple interpretations. Verify the values during human review; use distinct tight boxes next time only when the values occupy different printed locations.`
  }
  return `Fields '${previousField}' and '${field}' share one evidence box in the ${crop} crop. This is accepted because one printed cell or line may support multiple semantic attributes. Verify the association during human review; use distinct tight boxes next time only when the fields actually occupy different printed locations.`
}

function normalizeSharedEvidenceValue(value: z.infer<typeof rawValueSchema>): string {
  return String(value).normalize('NFKC').trim()
}

function normalizeTitleSharedEvidenceField(value: string): string {
  const normalized = value.trim().toLowerCase()
  if (['drawing_no', 'drawing number', 'drawing no', '图号', '图纸编号'].includes(normalized)) return 'drawing_no'
  if (['material_no', 'material number', 'material no', '物料号', '物料编号', '料号'].includes(normalized)) {
    return 'material_no'
  }
  if (['material_name', 'material name', 'part name', 'name', '物料名称', '名称', '品名'].includes(normalized)) {
    return 'material_name'
  }
  if (
    ['material_description', 'material desc', 'material description', 'description', '物料描述', '物料说明'].includes(
      normalized
    )
  ) {
    return 'material_description'
  }
  return normalized
}

function normalizeRawUnit(value: string | null | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized || undefined
}

function resolveObservationAttributeCode(attributeCode: string | undefined, rawAttributeName: string): string | undefined {
  const explicit = attributeCode?.trim()
  if (explicit) return explicit
  const raw = rawAttributeName.trim()
  return /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/.test(raw) ? raw : undefined
}

function normalizeComponentPath(value: string | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized && /^[a-z][a-z0-9_]*(?:\[[1-9]\d*\])?$/.test(normalized) ? normalized : undefined
}

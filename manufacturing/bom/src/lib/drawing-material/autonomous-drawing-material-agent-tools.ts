import type { RunnableConfig } from '@langchain/core/runnables'
import type { AgentMiddleware, IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { WorkspaceFilesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES, bomArtifactName } from '../constants'
import { AutonomousDrawingMaterialService } from './autonomous-drawing-material.service'
import { autonomousDrawingMaterialToolSchemas } from './autonomous-drawing-material-tool-schemas'
import { defineAutonomousDrawingAgentTool as defineAgentTool } from './define-autonomous-drawing-agent-tool'
import { DrawingRegistryExcelImportService } from './drawing-registry-excel-import.service'
import type { DrawingScope } from './drawing-material.types'

export { autonomousDrawingMaterialToolSchemas } from './autonomous-drawing-material-tool-schemas'

export function createAutonomousDrawingMaterialAgentTools(
  service: AutonomousDrawingMaterialService,
  registryExcelImportService: DrawingRegistryExcelImportService,
  scope: DrawingScope,
  context: IAgentMiddlewareContext
): NonNullable<AgentMiddleware['tools']> {
  const submit = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.submit>) => {
      const xpertId = context.xpertId?.trim()
      const conversationId = context.conversationId?.trim()
      if (!xpertId || !conversationId) throw new Error('The current xpertId and conversationId are required')
      const result = await service.submit(input.filePaths, scope, {
        ...scope,
        xpertId,
        conversationId,
        workspaceId: context.workspaceId,
        projectId: context.projectId
      }, requireWorkspaceFiles(context))
      return JSON.stringify({
        code: 'autonomous_drawing_material_submitted',
        requestId: result.requestId,
        cursor: result.cursor,
        status: result.status,
        totalCount: result.totalCount,
        queuedCount: result.queuedCount + result.processingCount,
        completedCount: result.completedCount,
        nextAction: result.completedCount === result.totalCount
          ? 'reply_summary'
          : 'Call bom_auto_drawing_material_wait_request now with this exact requestId and cursor.'
      })
    },
    {
      name: bomArtifactName('auto_drawing_material_submit'),
      description: 'Submit one to ten current chat attachment workspace paths for independent backend drawing standardization runs. Call exactly once per user message, then continue with wait_request using the returned requestId and cursor.',
      schema: autonomousDrawingMaterialToolSchemas.submit,
      verboseParsingErrors: true
    }
  )

  const waitRequest = defineAgentTool(
    async (
      input: z.infer<typeof autonomousDrawingMaterialToolSchemas.waitRequest>,
      config: RunnableConfig
    ) => JSON.stringify(
      await service.waitRequest(input.requestId, input.cursor, scope, config.signal)
    ),
    {
      name: bomArtifactName('auto_drawing_material_wait_request'),
      description: 'Wait up to 45 seconds for aggregate request progress to change. Reuse the returned cursor and call again whenever terminal=false, including changed=false. Stop only at terminal=true; do not replace this loop with get_request.',
      schema: autonomousDrawingMaterialToolSchemas.waitRequest,
      verboseParsingErrors: true
    }
  )

  const profileExcelPreview = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.profileExcelPreview>) => {
      const runtimeFile = await requireWorkspaceFiles(context).readRuntimeBuffer(input.filePath)
      const result = await registryExcelImportService.preview(
        scope,
        {
          buffer: runtimeFile.buffer,
          originalname: runtimeFile.reference.originalName ?? runtimeFile.name
        },
        'agent'
      )
      return JSON.stringify({
        code: result.code,
        previewId: result.previewId,
        canApply: result.canApply,
        summary: {
          categoryCount: result.categoryCount,
          rowCount: result.rowCount,
          ...result.counts
        },
        categories: result.categories.slice(0, 20),
        blockingIssues: result.blockingIssues.slice(0, 20).map((item) => item.message),
        warnings: result.warnings.slice(0, 20).map((item) => item.message),
        nextAction: result.nextAction
      })
    },
    {
      name: bomArtifactName('auto_drawing_material_profile_excel_preview'),
      description: 'Preview one current-chat .xlsx profile workbook before any Registry mutation. Pass only its workspace path. Returns compact category/attribute differences and blocking issues.',
      schema: autonomousDrawingMaterialToolSchemas.profileExcelPreview,
      verboseParsingErrors: true
    }
  )

  const profileExcelApply = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.profileExcelApply>) => {
      const result = await registryExcelImportService.apply(scope, input.previewId, input.changeSummary)
      return JSON.stringify({
        code: result.code,
        previewId: result.previewId,
        status: result.status,
        counts: {
          categoryCount: result.categoryCount,
          appliedCount: result.appliedCount,
          skippedCount: result.skippedCount
        },
        categories: result.categories.slice(0, 20),
        blockingIssues: result.blockingIssues.slice(0, 20).map((item) => item.message),
        nextAction: result.nextAction
      })
    },
    {
      name: bomArtifactName('auto_drawing_material_profile_excel_apply'),
      description: 'Apply a successful profile Excel preview to independent Registry drafts and validate them. This never publishes. Use the exact previewId and a concise user-visible changeSummary.',
      schema: autonomousDrawingMaterialToolSchemas.profileExcelApply,
      verboseParsingErrors: true
    }
  )

  const getRequest = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.getRequest>) => JSON.stringify(
      await service.getRequest(input.requestId, input.section, input.page, input.pageSize, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_get_request'),
      description: 'Read compact aggregate status for one submit requestId. Use only when the user explicitly asks for progress; never pass a requestId to get_run.',
      schema: autonomousDrawingMaterialToolSchemas.getRequest,
      verboseParsingErrors: true
    }
  )

  const getRun = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.getRun>) => JSON.stringify(
      await service.getRun(input.runId, input.section, input.page, input.pageSize, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_get_run'),
      description: 'Read one compact, paged section of an autonomous drawing run using a runId returned by get_request items. Never pass a submit requestId here.',
      schema: autonomousDrawingMaterialToolSchemas.getRun,
      verboseParsingErrors: true
    }
  )

  const preparePage = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.preparePage>) => JSON.stringify(
      await service.preparePage(input.runId, input.page, input.sourcePath, scope, requireWorkspaceFiles(context))
    ),
    {
      name: bomArtifactName('auto_drawing_material_prepare_page'),
      description: 'Deterministically register page orientation and create one upright page plus isolated title/feature crops. Pass the exact original parsed page workspace path; inspect only returned paths.',
      schema: autonomousDrawingMaterialToolSchemas.preparePage,
      verboseParsingErrors: true
    }
  )

  const skip = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.skip>) => JSON.stringify(
      await service.skip(input.runId, input.page, input.evidence, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_skip'),
      description: 'End the run as a successful business skip when the viewed title crop has no clearly printed material-number field and value.',
      schema: autonomousDrawingMaterialToolSchemas.skip,
      verboseParsingErrors: true
    }
  )

  const classify = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.classify>) => JSON.stringify(
      await service.classify(
        input.runId,
        input.materialNo,
        input.categoryCode,
        input.evidenceText,
        input.location,
        input.confidence,
        scope
      )
    ),
    {
      name: bomArtifactName('auto_drawing_material_classify'),
      description: 'Classify from a clearly printed title-block material number and visible evidence. location is [page,x,y,width,height,occurrenceIndex] on the complete upright page. Follow the returned cropPlan exactly; stop if status is needs_review.',
      schema: autonomousDrawingMaterialToolSchemas.classify,
      verboseParsingErrors: true
    }
  )

  const saveObservation = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.saveObservation>) => JSON.stringify(
      await service.saveObservation(
        input.runId,
        input.crop,
        input.observation,
        input.location,
        scope
      )
    ),
    {
      name: bomArtifactName('auto_drawing_material_save_observation'),
      description: 'Save exactly one registered target visible in the current crop. Scalar rawValue must be an exact literal substring of printed evidenceText, never normalized or inferred. wiring_sequence and connector.wiring_sequence may aggregate multiple printed cells only when every terminal/color token is present in evidenceText. segment.length requires rawValue to contain the matching explicitly printed A-E label and value, such as A=30±2 for segment[1]; if the label is absent, skip that target. wire.supplier must be an actual supplier/manufacturer name, never 有控/无控. Preserve printed Chinese quotation marks and never emit unescaped ASCII double quotes in tool JSON. observation also requires rawUnit (null when absent), actual confidence 0..1, and canonical componentPath (null for scalar; e.g. segment[1] for repeated fields). location is [page,x,y,width,height,occurrenceIndex] measured tightly in this crop. Never invent a target or evidence.',
      schema: autonomousDrawingMaterialToolSchemas.saveObservation,
      verboseParsingErrors: true
    }
  )

  const recordEmptyCrop = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.recordEmptyCrop>) => JSON.stringify(
      await service.recordEmptyCrop(input.runId, input.crop, input.reason, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_record_empty_crop'),
      description: 'Record that one planned crop was inspected but contained no clear target fact. Use this instead of inventing an observation.',
      schema: autonomousDrawingMaterialToolSchemas.recordEmptyCrop,
      verboseParsingErrors: true
    }
  )

  const finalize = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.finalize>) => JSON.stringify(
      await service.finalize(input.runId, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_finalize'),
      description: 'After every planned crop has a saved or empty inspection, invoke the existing normalization and rule-validation services and persist validated or needs_review status.',
      schema: autonomousDrawingMaterialToolSchemas.finalize,
      verboseParsingErrors: true
    }
  )

  const reportFailure = defineAgentTool(
    async (input: z.infer<typeof autonomousDrawingMaterialToolSchemas.reportFailure>) => JSON.stringify(
      await service.reportFailure(input.runId, input.errorCode, input.errorMessage, scope)
    ),
    {
      name: bomArtifactName('auto_drawing_material_report_failure'),
      description: 'Record an unrecoverable extraction failure while preserving already saved evidence and closing this request item.',
      schema: autonomousDrawingMaterialToolSchemas.reportFailure,
      verboseParsingErrors: true
    }
  )

  const tools = [
    submit,
    waitRequest,
    profileExcelPreview,
    profileExcelApply,
    getRequest,
    getRun,
    preparePage,
    skip,
    classify,
    saveObservation,
    recordEmptyCrop,
    finalize,
    reportFailure
  ]
  assertToolContract(tools)
  return tools
}

function requireWorkspaceFiles(context: IAgentMiddlewareContext) {
  const capabilities = context.runtime.capabilities
  if (!capabilities) throw new Error('Agent runtime capabilities are unavailable')
  return capabilities.require(WorkspaceFilesRuntimeCapability)
}

function assertToolContract(tools: NonNullable<AgentMiddleware['tools']>) {
  const names = tools.map((tool) => tool.name)
  const expected = [...BOM_AUTONOMOUS_DRAWING_MATERIAL_TOOL_NAMES]
  if (names.length !== expected.length || expected.some((name, index) => names[index] !== name)) {
    throw new Error('Autonomous Drawing Material tool registration does not match the declared capability contract')
  }
}

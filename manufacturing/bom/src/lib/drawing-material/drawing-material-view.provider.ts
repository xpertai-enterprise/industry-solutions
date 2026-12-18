import { createHash, randomUUID } from 'node:crypto'
import { ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type {
  IconDefinition,
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewFileAccessDefinition,
  XpertViewFileAccessRequest,
  XpertViewQuery,
  XpertViewScalar
} from '@xpert-ai/contracts'
import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  type IXpertViewExtensionProvider,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider,
  type WorkspaceFile,
  WorkspaceFilesRuntimeCapability,
  type WorkspacePortableFileReference,
  type XpertViewFileActionFile,
  type XpertViewFileResource,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_PROVIDER_KEY,
  BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY,
  BOM_DRAWING_MATERIAL_TOOL_NAMES,
  BOM_DRAWING_MATERIAL_VIEW_KEY,
  BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY,
  BOM_MATERIAL_PRICE_LIST_VIEW_KEY,
  BOM_QUICK_QUOTATION_FEATURE
} from '../constants'
import { DrawingCharacteristicDeliveryService } from './drawing-characteristic-delivery.service'
import { DrawingExtractionService } from './drawing-extraction.service'
import { DrawingExtractionQueueService } from './drawing-extraction-queue.service'
import {
  DrawingBatchEditConflictError,
  DrawingRecognitionBatchService
} from './drawing-recognition-batch.service'
import type {
  DrawingOutputColumnMapping,
  DrawingOutputMappingProfile
} from './drawing-material.entities'
import type {
  DrawingMaterialCategoryCode,
  DrawingBatchEditChange,
  DrawingLibraryKnowledgebaseLinkDto,
  DrawingNormalizedValue,
  DrawingRegistryAttributeInput,
  DrawingRegistryRule,
  DrawingScope
} from './drawing-material.types'
import { DrawingRegistryService, type DrawingRegistryViewResource } from './drawing-registry.service'
import {
  DrawingLibraryService,
  type DrawingLibraryAttributeFilter
} from './drawing-library.service'
import { DrawingLibraryQueueService } from './drawing-library-queue.service'
import {
  drawingMaterialWorkspaceFileOwnerError,
  drawingMaterialText,
  localizedDrawingMaterialActionMessage
} from './drawing-material-i18n'
import { DrawingMaterialPricingService } from './drawing-material-pricing.service'
import { DrawingRegistryExcelImportService } from './drawing-registry-excel-import.service'
import { DrawingStandardizationOrchestratorService } from './drawing-standardization-orchestrator.service'
import { parseDrawingMaterialCategoryPurpose } from './drawing-category-purpose'

const requireFromHere = createRequire(__filename)
const text = drawingMaterialText
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DRAWING_FILE_ACCESS: XpertViewFileAccessDefinition = { purposes: ['preview', 'download'] }
const DOWNLOAD_FILE_ACCESS: XpertViewFileAccessDefinition = { purposes: ['download'] }
const DRAWING_DOWNLOAD_FOLDERS = [
  'exports/drawing-material',
  'templates/drawing-material-registry',
  'exports/drawing-material-library'
] as const

class DrawingSourceFileUnavailableError extends Error {
  readonly errorCode = 'drawing_source_file_missing'

  constructor() {
    super('Drawing source file is missing from workspace storage')
  }
}
const VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3h18v14H3z"/><path d="M7 21h10"/><path d="M9 17v4"/><path d="M15 17v4"/><circle cx="9" cy="9" r="2"/><path d="m13 12 2-2 3 3"/></svg>',
  alt: 'Drawing Material'
} satisfies IconDefinition

const PRICE_LIST_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2h9l3 3v17H6z"/><path d="M14 2v4h4"/><path d="M9 10h6M9 14h6M9 18h4"/><path d="M3 7h3M3 11h3M3 15h3"/></svg>',
  alt: 'Material Price Lists'
} satisfies IconDefinition

const actionInputSchema = {
  type: 'object',
  properties: {
    batchId: { type: 'string' },
    batchName: { type: 'string' },
    documentIds: { type: 'array', items: { type: 'string' } },
    materialKeys: { type: 'array', items: { type: 'string' } },
    expectedBatchRevision: { type: 'number' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['material_no', 'characteristic'] },
          itemId: { type: 'string' },
          materialNo: { type: 'string' },
          materialKey: { type: 'string' },
          categoryCode: { type: 'string' },
          registryVersion: { type: 'string' },
          attributeCode: { type: 'string' },
          componentPath: { type: 'string' },
          displayValue: { type: 'string' },
          unit: { type: 'string' },
          selectedSourceCharacteristicId: { type: 'string' },
          expectedRevision: { type: 'number' },
          comment: { type: 'string' }
        },
        required: ['kind']
      }
    },
    documentId: { type: 'string' },
    runId: { type: 'string' },
    characteristicId: { type: 'string' },
    characteristicIds: { type: 'array', items: { type: 'string' } },
    issueId: { type: 'string' },
    proposalId: { type: 'string' },
    categoryCode: { type: 'string' },
    decision: { type: 'string' },
    displayValue: { type: 'string' },
    unit: { type: 'string' },
    comment: { type: 'string' },
    factory: { type: 'string' },
    owner: { type: 'string' },
    createdAt: { type: 'string' },
    materialNo: { type: 'string' },
    valueType: {
      type: 'string',
      enum: ['string', 'number', 'boolean', 'enum', 'dimension', 'tolerance', 'object', 'list']
    },
    defaultUnit: { type: 'string' },
    aliases: { type: 'array', items: { type: 'string' } },
    enumValues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          code: { type: 'string' },
          labels: { type: 'array', items: { type: 'string' } }
        },
        required: ['code', 'labels']
      }
    },
    enumValuesJson: { type: 'string' },
    rulesJson: { type: 'string' },
    version: { type: 'string' },
    code: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    purpose: { type: 'string', enum: ['material_standardization', 'quotation_support'] },
    status: { type: 'string' },
    classificationHints: { type: 'array', items: { type: 'string' } },
    ontologyResourceId: { type: 'string' },
    requestedVersion: { type: 'string' },
    expectedRevision: { type: 'number' },
    attributeId: { type: 'string' },
    changeSummary: { type: 'string' },
    syncRunId: { type: 'string' },
    mappingId: { type: 'string' },
    cardinality: { type: 'string', enum: ['single', 'repeatable'] },
    componentType: { type: 'string' },
    allowedUnits: { type: 'array', items: { type: 'string' } },
    required: { type: 'boolean' },
    active: { type: 'boolean' },
    ontologyPropertyCode: { type: 'string' },
    rules: { type: 'array', items: { type: 'object', properties: {} } },
    target: { type: 'string', enum: ['excel', 'material_master', 'erp', 'plm'] },
    templateRange: { type: 'string' },
    columns: { type: 'array', items: { type: 'object', properties: {} } },
    externalContextFields: { type: 'array', items: { type: 'string' } },
    componentExpansionLimits: { type: 'object', properties: {} },
    attributeCode: { type: 'string' },
    searchId: { type: 'string' },
    priceListId: { type: 'string' },
    priceListName: { type: 'string' },
    currency: { type: 'string' },
    externalSystem: { type: 'string' },
    coverage: { type: 'number' },
    quotationId: { type: 'string' },
    quotationName: { type: 'string' },
    customerName: { type: 'string' },
    locale: { type: 'string', enum: ['en-US', 'zh-Hans'] },
    snapshotId: { type: 'string' },
    validDays: { type: 'number' },
    taxRate: { type: 'number' },
    previewId: { type: 'string' }
  }
} satisfies JsonSchemaObjectType

@Injectable()
@ViewExtensionProvider(BOM_DRAWING_MATERIAL_PROVIDER_KEY)
export class DrawingMaterialViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly extractionService: DrawingExtractionService,
    private readonly deliveryService: DrawingCharacteristicDeliveryService,
    private readonly registryService: DrawingRegistryService,
    private readonly extractionQueue: DrawingExtractionQueueService,
    @Optional()
    private readonly batchService?: DrawingRecognitionBatchService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional()
    private readonly drawingLibraryService?: DrawingLibraryService,
    @Optional()
    private readonly drawingLibraryQueue?: DrawingLibraryQueueService,
    @Optional()
    private readonly pricingService?: DrawingMaterialPricingService,
    @Optional()
    private readonly registryExcelImportService?: DrawingRegistryExcelImportService,
    @Optional()
    private readonly standardizationOrchestrator?: DrawingStandardizationOrchestratorService
  ) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return context.hostType === 'agent'
  }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [
      {
        key: BOM_DRAWING_MATERIAL_VIEW_KEY,
        title: text('Drawing Characteristics', '图纸特性提取'),
        description: text(
          'Upload PDF drawings, review evidence-backed characteristics, manage exceptions and publish confirmed values.',
          '上传 PDF 图纸，审核带证据的物料特性，处理异常并发布已确认值。'
        ),
        icon: VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 24 : 14,
        refreshable: true,
        activation: { requiredFeatures: [BOM_DRAWING_MATERIAL_FEATURE] },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Drawing Characteristics', '图纸特性提取'),
                  order: 24,
                  icon: VIEW_ICON
                }
              }
            }
          : {}),
        source: { provider: BOM_DRAWING_MATERIAL_PROVIDER_KEY, plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME },
        fileAccess: DRAWING_FILE_ACCESS,
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: { isolation: 'iframe', entry: BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY },
          dataSource: { mode: 'platform' }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsParameters: true,
            defaultPageSize: 25
          },
          cache: { enabled: false }
        },
        hostEvents: {
          subscriptions: [
            {
              key: 'drawing-characteristics-tool-completed',
              event: 'assistant.tool.completed',
              filter: { sources: ['chatkit'], toolNames: [...BOM_DRAWING_MATERIAL_TOOL_NAMES] },
              action: { type: 'forward', debounceMs: 800 }
            }
          ]
        },
        clientCommands: [
          {
            key: 'workbench.file.open',
            label: text('Open Workspace File', '打开工作区文件')
          },
          {
            key: WORKBENCH_NAVIGATION_OPEN_COMMAND,
            label: text('Open Assistant Conversation', '打开助手会话')
          }
        ],
        actions: [
          {
            key: 'refresh',
            label: text('Refresh', '刷新'),
            icon: 'ri-refresh-line',
            placement: 'toolbar',
            actionType: 'refresh'
          },
          {
            key: 'upload_drawing_file',
            label: text('Upload Drawing', '上传图纸'),
            icon: 'ri-upload-cloud-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file',
            inputSchema: actionInputSchema
          },
          {
            key: 'upload_drawing_similarity_query',
            label: text('Upload and Match', '上传并匹配'),
            icon: 'ri-search-eye-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file',
            inputSchema: actionInputSchema
          },
          {
            key: 'start_drawing_similarity_search',
            label: text('Find Similar Drawings', '查找相似图纸'),
            icon: 'ri-node-tree',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'reindex_drawing_library',
            label: text('Rebuild Drawing Index', '重建图纸索引'),
            icon: 'ri-database-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'create_drawing_batch',
            label: text('Create Drawing Batch', '创建图纸批次'),
            icon: 'ri-stack-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'add_drawing_batch_documents',
            label: text('Add Existing Drawings', '添加已有图纸'),
            icon: 'ri-file-add-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'save_drawing_batch_edits',
            label: text('Save Batch Changes', '保存批次修改'),
            icon: 'ri-save-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'confirm_drawing_batch_materials',
            label: text('Confirm Materials', '确认物料'),
            icon: 'ri-check-double-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'seal_drawing_batch',
            label: text('Seal Drawing Batch', '确认并封版'),
            icon: 'ri-lock-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'export_drawing_batch_matrix_excel',
            label: text('Download Material Library Excel', '下载物料库 Excel'),
            icon: 'ri-file-excel-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'create_drawing_batch_revision',
            label: text('Create Batch Revision', '创建批次修订'),
            icon: 'ri-git-branch-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'retry_drawing_extraction',
            label: text('Process Again', '重新处理'),
            icon: 'ri-restart-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'correct_drawing_classification',
            label: text('Correct Drawing Category', '更正图纸分类'),
            icon: 'ri-price-tag-3-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'start_drawing_extraction',
            label: text('Start Extraction', '开始处理'),
            icon: 'ri-play-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'review_drawing_characteristic',
            label: text('Review Characteristic', '审核特性'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'bulk_confirm_drawing_characteristics',
            label: text('Batch Confirm', '批量确认'),
            icon: 'ri-check-double-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'resolve_drawing_review_issue',
            label: text('Resolve Issue', '处理异常'),
            icon: 'ri-tools-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'review_drawing_attribute_proposal',
            label: text('Review Proposal', '审核新属性'),
            icon: 'ri-draft-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'merge_drawing_attribute_proposal',
            label: text('Merge Proposal', '合并提案'),
            icon: 'ri-git-merge-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'publish_drawing_attribute_proposal',
            label: text('Publish Proposal Version', '发布新属性版本'),
            icon: 'ri-git-commit-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'activate_drawing_registry_version',
            label: text('Activate Registry Version', '激活注册版本'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'sync_drawing_registry',
            label: text('Sync Ontology', '同步本体'),
            icon: 'ri-cloud-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'create_drawing_registry_category',
            label: text('Create Category', '新建类别'),
            icon: 'ri-add-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'download_drawing_registry_excel_template',
            label: text('Download Profile Template', '下载画像模板'),
            icon: 'ri-download-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'preview_drawing_registry_excel_import',
            label: text('Import Profile Excel', '导入画像 Excel'),
            icon: 'ri-file-excel-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'apply_drawing_registry_excel_import',
            label: text('Create Drafts from Excel', '从 Excel 生成草稿'),
            icon: 'ri-git-branch-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'update_drawing_registry_category',
            label: text('Update Category', '更新类别'),
            icon: 'ri-edit-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'create_drawing_registry_draft',
            label: text('Create Registry Draft', '创建注册草稿'),
            icon: 'ri-git-branch-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'discard_drawing_registry_draft',
            label: text('Discard Registry Draft', '放弃注册草稿'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'upsert_drawing_registry_attribute',
            label: text('Save Registry Attribute', '保存注册属性'),
            icon: 'ri-save-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'deprecate_drawing_registry_attribute',
            label: text('Deprecate Registry Attribute', '停用注册属性'),
            icon: 'ri-forbid-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'delete_drawing_registry_attribute',
            label: text('Delete Registry Attribute', '删除注册属性'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'validate_drawing_registry_draft',
            label: text('Validate Registry Draft', '校验注册草稿'),
            icon: 'ri-shield-check-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'publish_drawing_registry_version',
            label: text('Publish Registry Version', '发布注册版本'),
            icon: 'ri-upload-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'preview_drawing_registry_sync',
            label: text('Preview Ontology Sync', '预览本体同步'),
            icon: 'ri-cloud-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'apply_drawing_registry_sync',
            label: text('Apply Ontology Sync', '应用本体同步'),
            icon: 'ri-cloud-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'save_drawing_output_mapping_draft',
            label: text('Save Output Mapping Draft', '保存输出映射草稿'),
            icon: 'ri-table-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'validate_drawing_output_mapping',
            label: text('Validate Output Mapping', '校验输出映射'),
            icon: 'ri-shield-check-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'activate_drawing_output_mapping',
            label: text('Activate Output Mapping', '激活输出映射'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'submit_drawing_batch_standardization',
            label: text('Submit Material Standardization', '提交物料标准化'),
            icon: 'ri-git-merge-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'export_drawing_characteristics_excel',
            label: text('Export Excel', '导出 Excel'),
            icon: 'ri-file-excel-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'delete_drawing_document',
            label: text('Delete Drawing Task', '删除图纸任务'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'resolve_drawing_source_file',
            label: text('Open Source Drawing', '打开原图'),
            icon: 'ri-file-search-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          }
        ]
      },
      {
        key: BOM_MATERIAL_PRICE_LIST_VIEW_KEY,
        title: text('Material Price Lists', '价格表'),
        description: text(
          'Maintain material prices used by the Quick Quotation workflow.',
          '维护快速报价使用的物料价格。'
        ),
        icon: PRICE_LIST_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 26 : 16,
        refreshable: true,
        activation: { requiredFeatures: [BOM_QUICK_QUOTATION_FEATURE] },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Material Price Lists', '价格表'),
                  order: 26,
                  icon: PRICE_LIST_ICON
                }
              }
            }
          : {}),
        source: { provider: BOM_DRAWING_MATERIAL_PROVIDER_KEY, plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME },
        fileAccess: DOWNLOAD_FILE_ACCESS,
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: { isolation: 'iframe', entry: BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY },
          dataSource: { mode: 'platform' }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsParameters: true,
            defaultPageSize: 100
          },
          cache: { enabled: false }
        },
        actions: [
          {
            key: 'refresh',
            label: text('Refresh', '刷新'),
            icon: 'ri-refresh-line',
            placement: 'toolbar',
            actionType: 'refresh'
          },
          {
            key: 'download_material_price_template',
            label: text('Download Import Template', '下载导入模板'),
            icon: 'ri-download-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema
          },
          {
            key: 'upload_material_price_list',
            label: text('Import Price List', '导入价格表'),
            icon: 'ri-file-excel-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file',
            inputSchema: actionInputSchema,
            permissions: []
          },
          {
            key: 'create_simulated_material_prices',
            label: text('Generate Simulated Prices', '生成模拟价格'),
            icon: 'ri-flask-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: actionInputSchema,
            permissions: []
          }
        ]
      }
    ]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    const entryKey = viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY
      && component.entry === BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY
      ? BOM_DRAWING_MATERIAL_REMOTE_ENTRY_KEY
      : viewKey === BOM_MATERIAL_PRICE_LIST_VIEW_KEY
          && component.entry === BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY
        ? BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY
        : undefined
    if (!entryKey) {
      return {
        html: '<!doctype html><html><body>Unsupported remote component entry.</body></html>',
        contentType: 'text/html; charset=utf-8'
      }
    }
    const appScript = await readFile(
      join(__dirname, '..', 'remote-components', entryKey, 'app.js'),
      'utf8'
    )
    const appCss = await readFile(
      join(__dirname, '..', 'remote-components', entryKey, 'app.css'),
      'utf8'
    )
    const react = await readPackageFile('react', 'umd/react.production.min.js')
    const reactDom = await readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    return {
      html: renderRemoteReactIframeHtml({
        title: entryKey === BOM_MATERIAL_PRICE_LIST_REMOTE_ENTRY_KEY ? 'Material Price Lists' : 'Drawing Material',
        lang: 'zh-Hans',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async resolveViewFile(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    request: XpertViewFileAccessRequest
  ): Promise<XpertViewFileResource> {
    const scope = scopeFromContext(context)
    let reference: WorkspacePortableFileReference
    let fileName: string
    let mimeType: string

    if (viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY && request.purpose === 'preview') {
      const documentId = requireDrawingSourceFileKey(request.fileKey)
      if (request.targetId && request.targetId !== documentId) {
        throw new Error('Drawing source file target does not match the requested document')
      }
      const data = await this.deliveryService.getDocumentFileReference(scope, documentId)
      reference = scopeWorkspaceReference(data.fileRef, context)
      fileName = data.fileName || reference.originalName || reference.name || 'drawing-source'
      mimeType = data.mimeType || reference.mimeType || 'application/octet-stream'
    } else if (viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY && request.purpose === 'download') {
      const filePath = requireWorkspacePathInFolders(request.fileKey, DRAWING_DOWNLOAD_FOLDERS)
      fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
      mimeType = XLSX_MIME_TYPE
      reference = xpertWorkspaceReference(context, filePath, fileName, mimeType)
    } else if (viewKey === BOM_MATERIAL_PRICE_LIST_VIEW_KEY && request.purpose === 'download') {
      const filePath = requireWorkspacePathInFolders(request.fileKey, ['templates/material-price-list'])
      fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
      mimeType = XLSX_MIME_TYPE
      reference = xpertWorkspaceReference(context, filePath, fileName, mimeType)
    } else {
      throw new Error('Drawing material file access request is invalid')
    }

    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    try {
      const resolved = await workspaceFiles.resolveFile(reference)
      return {
        reference: {
          ...reference,
          size: resolved.size ?? reference.size ?? null
        },
        fileName,
        mimeType,
        ...(typeof resolved.size === 'number' ? { size: resolved.size } : {})
      }
    } catch (error) {
      if (isWorkspaceFileMissingError(error)) throw new DrawingSourceFileUnavailableError()
      throw error
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery
  ): Promise<XpertViewDataResult> {
    if (viewKey !== BOM_DRAWING_MATERIAL_VIEW_KEY && viewKey !== BOM_MATERIAL_PRICE_LIST_VIEW_KEY) return {}
    const scope = scopeFromContext(context)
    if (viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY) await this.registryService.ensureSeeded(scope)
    const requestedTable = getStringParameter(query.parameters, 'table')
    const table = viewKey === BOM_MATERIAL_PRICE_LIST_VIEW_KEY
      ? requestedTable === 'material_prices' ? 'material_prices' : 'price_lists'
      : normalizeTable(requestedTable)
    if (table === 'price_lists') {
      const result = await this.requirePricingService().listPriceLists(scope, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: getStringParameter(query.parameters, 'status')
      })
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
        }
      }
    }
    if (table === 'material_prices') {
      const result = await this.requirePricingService().listPriceEntries(scope, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        priceListId: getStringParameter(query.parameters, 'priceListId'),
        status: getStringParameter(query.parameters, 'status')
      })
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
        }
      }
    }
    if (table === 'drawing_library') {
      const result = await this.requireDrawingLibraryService().listDocuments(scope, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: getStringParameter(query.parameters, 'status'),
        categoryCode: getStringParameter(query.parameters, 'categoryCode'),
        indexStatus: getStringParameter(query.parameters, 'indexStatus'),
        batchId: getStringParameter(query.parameters, 'batchId'),
        filters: parseDrawingLibraryFilters(getStringParameter(query.parameters, 'filtersJson'))
      })
      const similarity = this.registryService.getConfig(scope).similarity
      const knowledgebase: DrawingLibraryKnowledgebaseLinkDto = {
        enabled: similarity.enabled,
        ...(similarity.knowledgebaseId?.trim() ? { id: similarity.knowledgebaseId.trim() } : {})
      }
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize },
          knowledgebase
        }
      }
    }
    if (table === 'drawing_library_detail') {
      const detail = await this.requireDrawingLibraryService().getDocumentDetail(
        scope,
        requireStringParameter(query.parameters, 'documentId')
      )
      return {
        item: detail,
        summary: { tableKey: table },
        meta: { tableKey: table, detail }
      }
    }
    if (table === 'drawing_similarity_searches') {
      const result = await this.requireDrawingLibraryService().listSearches(scope, {
        page: query.page,
        pageSize: query.pageSize,
        documentId: getStringParameter(query.parameters, 'documentId')
      })
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
        }
      }
    }
    if (table === 'drawing_similarity_search_detail') {
      const detail = await this.requireDrawingLibraryService().getSearch(
        scope,
        requireStringParameter(query.parameters, 'searchId')
      )
      return { item: detail, summary: { tableKey: table }, meta: { tableKey: table, detail } }
    }
    if (table === 'batches') {
      const result = await this.requireBatchService().listBatches(scope, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: getStringParameter(query.parameters, 'status')
      })
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
        }
      }
    }
    if (table === 'batch_matrix') {
      const result = await this.requireBatchService().getMatrix(scope, requireStringParameter(query.parameters, 'batchId'), {
        categoryCode: getStringParameter(query.parameters, 'categoryCode'),
        registryVersion: getStringParameter(query.parameters, 'registryVersion')
      })
      return {
        items: result.rows,
        total: result.rows.length,
        summary: { tableKey: table, batchId: result.batch.id },
        meta: {
          tableKey: table,
          matrix: result,
          table: { key: table, items: result.rows, total: result.rows.length, page: 1, pageSize: result.rows.length || 1 }
        }
      }
    }
    if (table === 'batch_edit_history') {
      const result = await this.requireBatchService().listEditHistory(
        scope,
        requireStringParameter(query.parameters, 'batchId'),
        { page: query.page, pageSize: query.pageSize }
      )
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table },
        meta: {
          tableKey: table,
          table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
        }
      }
    }
    if (table === 'registry') {
      const resource = normalizeRegistryResource(getStringParameter(query.parameters, 'registryResource'))
      const result = await this.registryService.queryView(scope, resource, {
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: getStringParameter(query.parameters, 'status'),
        categoryCode: getStringParameter(query.parameters, 'categoryCode'),
        version: getStringParameter(query.parameters, 'version'),
        compareVersion: getStringParameter(query.parameters, 'compareVersion'),
        target: getStringParameter(query.parameters, 'target')
      })
      const canManageRegistry = true
      return {
        items: result.items,
        total: result.total,
        summary: { tableKey: table, registryResource: resource, ...result.summary },
        meta: {
          tableKey: table,
          registryResource: resource,
          registry: { ...result.summary, canManageRegistry },
          table: {
            key: `${table}:${resource}`,
            items: result.items,
            total: result.total,
            page: result.page,
            pageSize: result.pageSize
          }
        }
      }
    }
    const tableInput = {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: getStringParameter(query.parameters, 'status'),
      documentId: getStringParameter(query.parameters, 'documentId'),
      runId: getStringParameter(query.parameters, 'runId'),
      batchId: getStringParameter(query.parameters, 'batchId')
    }
    let result = await this.deliveryService.listTable(scope, table, tableInput)
    if (table === 'documents') {
      const runIds = result.items.flatMap((item) => {
        if (!isRecord(item)) return []
        const runId = readRecordString(item, 'runId') ?? readRecordString(item, 'latestRunId')
        return runId ? [runId] : []
      })
      const reconciliation = await this.extractionQueue.reconcileRuns(runIds, scope)
      if (reconciliation.changedCount) {
        result = await this.deliveryService.listTable(scope, table, tableInput)
      }
    }
    return {
      items: result.items,
      total: result.total,
      summary: { tableKey: table },
      meta: {
        tableKey: table,
        table: { key: table, items: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
      }
    }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_DRAWING_MATERIAL_VIEW_KEY && viewKey !== BOM_MATERIAL_PRICE_LIST_VIEW_KEY) {
      return failure('Unsupported view')
    }
    const priceListView = viewKey === BOM_MATERIAL_PRICE_LIST_VIEW_KEY
    if (
      priceListView
      && actionKey !== 'refresh'
      && actionKey !== 'download_material_price_template'
      && actionKey !== 'create_simulated_material_prices'
    ) {
      return failure('Unsupported action')
    }
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'refresh') {
        return success(priceListView ? 'Material prices refreshed' : 'Drawing characteristics refreshed')
      }
      if (priceListView && actionKey === 'download_material_price_template') {
        return this.exportPriceListTemplate(context, getInputString(request, 'locale') ?? context.locale)
      }
      if (priceListView && actionKey === 'create_simulated_material_prices') {
        const result = await this.requirePricingService().createSimulatedPriceList(scope, {
          name: getInputString(request, 'priceListName'),
          currency: getInputString(request, 'currency'),
          coverage: getInputNumber(request, 'coverage')
        })
        return { ...success('Simulated material prices created'), data: result }
      }
      if (priceListView) return failure('Unsupported action')
      if (actionKey === 'download_drawing_registry_excel_template') {
        return this.exportRegistryExcelTemplate(context, getInputString(request, 'locale') ?? context.locale)
      }
      if (actionKey === 'apply_drawing_registry_excel_import') {
        const result = await this.requireRegistryExcelImportService().apply(
          scope,
          requireInputString(request, 'previewId'),
          requireInputString(request, 'changeSummary')
        )
        return { ...success('Drawing Registry drafts created and validated'), data: result }
      }
      if (actionKey === 'start_drawing_similarity_search') {
        const documentId = requireInputString(request, 'documentId')
        const search = await this.requireDrawingLibraryService().createSearch(
          scope,
          documentId,
          getInputString(request, 'runId')
        )
        const queued = await this.requireDrawingLibraryQueue().enqueueMatch(
          { documentId, runId: search.queryRunId, searchId: search.id, xpertId: context.hostId },
          scope
        )
        return {
          ...success('Drawing similarity search queued'),
          data: { searchId: search.id, status: 'queued', queueJobId: queued.jobId }
        }
      }
      if (actionKey === 'reindex_drawing_library') {
        const result = await this.requireDrawingLibraryQueue().enqueueFullReindex(scope, context.hostId)
        return { ...success('Drawing library reindex queued'), data: result }
      }
      if (actionKey === 'create_drawing_batch') {
        const batch = await this.requireBatchService().createBatch(scope, { name: getInputString(request, 'batchName') })
        return { ...success('Drawing batch created'), data: { batchId: batch.id, batch } }
      }
      if (actionKey === 'add_drawing_batch_documents') {
        const result = await this.requireBatchService().addDocuments(
          scope,
          requireInputString(request, 'batchId'),
          requireInputStringArray(request, 'documentIds')
        )
        return { ...success('Drawings added to batch'), data: result }
      }
      if (actionKey === 'save_drawing_batch_edits') {
        const result = await this.requireBatchService().saveEdits(
          scope,
          requireInputString(request, 'batchId'),
          requireInputNumber(request, 'expectedBatchRevision'),
          readBatchEditChanges(request)
        )
        return { ...success('Drawing batch changes saved'), data: result }
      }
      if (actionKey === 'confirm_drawing_batch_materials') {
        const result = await this.requireBatchService().confirmMaterials(
          scope,
          requireInputString(request, 'batchId'),
          requireInputStringArray(request, 'materialKeys')
        )
        return { ...success('Drawing batch materials confirmed'), data: result }
      }
      if (actionKey === 'seal_drawing_batch') {
        const snapshot = await this.requireBatchService().sealBatch(scope, requireInputString(request, 'batchId'))
        return { ...success('Drawing batch sealed'), data: { snapshotId: snapshot.snapshotId, snapshot } }
      }
      if (actionKey === 'export_drawing_batch_matrix_excel') {
        return this.exportBatchMatrixExcel(
          context,
          scope,
          requireInputString(request, 'batchId'),
          {
            categoryCode: getInputString(request, 'categoryCode'),
            registryVersion: getInputString(request, 'registryVersion'),
            locale: getInputString(request, 'locale') ?? context.locale
          }
        )
      }
      if (actionKey === 'create_drawing_batch_revision') {
        const batch = await this.requireBatchService().createRevision(scope, requireInputString(request, 'batchId'))
        return { ...success('Drawing batch revision created'), data: { batchId: batch.id, batch } }
      }
      if (actionKey === 'create_drawing_registry_category') {
        const result = await this.registryService.createCategory(scope, {
          code: requireInputString(request, 'code'),
          name: requireInputString(request, 'name'),
          description: getInputString(request, 'description'),
          purpose: parseDrawingMaterialCategoryPurpose(getInputString(request, 'purpose')),
          classificationHints: readInputStringArray(request, 'classificationHints'),
          ontologyResourceId: getInputString(request, 'ontologyResourceId')
        })
        return {
          ...success('Drawing registry category created'),
          data: { categoryCode: result.category.code, version: result.draft.version, revision: result.draft.revision }
        }
      }
      if (actionKey === 'update_drawing_registry_category') {
        const category = await this.registryService.updateCategory(scope, requireInputString(request, 'categoryCode'), {
          name: getInputString(request, 'name'),
          description: getInputString(request, 'description'),
          purpose: getInputString(request, 'purpose')
            ? parseDrawingMaterialCategoryPurpose(getInputString(request, 'purpose'))
            : undefined,
          status: normalizeCategoryStatus(getInputString(request, 'status')),
          classificationHints: readOptionalInputStringArray(request, 'classificationHints'),
          ontologyResourceId: getInputString(request, 'ontologyResourceId')
        })
        return {
          ...success('Drawing registry category updated'),
          data: { categoryCode: category.code, version: category.activeVersion }
        }
      }
      if (actionKey === 'create_drawing_registry_draft') {
        const draft = await this.registryService.createDraft(
          scope,
          requireInputString(request, 'categoryCode'),
          getInputString(request, 'requestedVersion') ?? getInputString(request, 'version')
        )
        return {
          ...success('Drawing registry draft created'),
          data: { categoryCode: draft.categoryCode, version: draft.version, revision: draft.revision }
        }
      }
      if (actionKey === 'discard_drawing_registry_draft') {
        const result = await this.registryService.discardDraft(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version'),
          requireInputNumber(request, 'expectedRevision')
        )
        return { ...success('Drawing registry draft discarded'), data: result }
      }
      if (actionKey === 'upsert_drawing_registry_attribute') {
        const result = await this.registryService.upsertAttribute(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version'),
          requireInputNumber(request, 'expectedRevision'),
          readRegistryAttributeInput(request)
        )
        return {
          ...success('Drawing registry attribute saved'),
          data: {
            categoryCode: result.definition.categoryCode,
            version: result.definition.version,
            revision: result.revision,
            attributeId: result.definition.id
          }
        }
      }
      if (actionKey === 'deprecate_drawing_registry_attribute') {
        const result = await this.registryService.deprecateAttribute(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version'),
          requireInputNumber(request, 'expectedRevision'),
          getInputString(request, 'attributeId') ?? requireTargetId(request)
        )
        return {
          ...success('Drawing registry attribute deprecated'),
          data: {
            categoryCode: result.definition.categoryCode,
            version: result.definition.version,
            revision: result.revision,
            attributeId: result.definition.id
          }
        }
      }
      if (actionKey === 'delete_drawing_registry_attribute') {
        const result = await this.registryService.deleteAttribute(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version'),
          requireInputNumber(request, 'expectedRevision'),
          getInputString(request, 'attributeId') ?? requireTargetId(request)
        )
        return {
          ...success('Drawing registry attribute deleted'),
          data: result
        }
      }
      if (actionKey === 'validate_drawing_registry_draft') {
        const validation = await this.registryService.validateDraft(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version')
        )
        return {
          ...success(
            validation.valid ? 'Drawing registry draft is valid' : 'Drawing registry draft has validation errors'
          ),
          data: {
            categoryCode: requireInputString(request, 'categoryCode'),
            version: requireInputString(request, 'version'),
            validation
          }
        }
      }
      if (actionKey === 'publish_drawing_registry_version') {
        const result = await this.registryService.publishDraft(
          scope,
          requireInputString(request, 'categoryCode'),
          requireInputString(request, 'version'),
          requireInputNumber(request, 'expectedRevision'),
          requireInputString(request, 'changeSummary')
        )
        return {
          ...success('Drawing registry version published and activated'),
          data: {
            categoryCode: result.category.code,
            version: result.version.version,
            revision: result.version.revision
          }
        }
      }
      if (actionKey === 'preview_drawing_registry_sync') {
        const run = await this.registryService.previewOntologySync(scope, requireInputString(request, 'categoryCode'))
        return {
          ...success('Drawing registry synchronization preview created'),
          data: {
            categoryCode: run.categoryCode,
            syncRunId: run.id,
            version: run.localVersion,
            summary: run.summary,
            warnings: run.warnings
          }
        }
      }
      if (actionKey === 'apply_drawing_registry_sync') {
        const result = await this.registryService.applyOntologySync(
          scope,
          getInputString(request, 'syncRunId') ?? requireTargetId(request)
        )
        return {
          ...success('Drawing registry synchronization applied without changing the active version'),
          data: {
            categoryCode: result.run.categoryCode,
            syncRunId: result.run.id,
            version: result.run.localVersion,
            proposalCount: result.proposalCount,
            warnings: result.warnings
          }
        }
      }
      if (actionKey === 'save_drawing_output_mapping_draft') {
        const mapping = await this.registryService.saveMappingDraft(
          scope,
          requireInputString(request, 'categoryCode'),
          getInputNumber(request, 'expectedRevision'),
          readMappingInput(request)
        )
        return {
          ...success('Drawing output mapping draft saved'),
          data: {
            categoryCode: mapping.categoryCode,
            mappingId: mapping.id,
            version: mapping.version,
            revision: mapping.revision
          }
        }
      }
      if (actionKey === 'validate_drawing_output_mapping') {
        const mappingId = getInputString(request, 'mappingId') ?? requireTargetId(request)
        const issues = await this.registryService.validateMapping(scope, mappingId)
        return {
          ...success(
            issues.length
              ? 'Drawing output mapping validation completed with issues'
              : 'Drawing output mapping is valid'
          ),
          data: { mappingId, issues }
        }
      }
      if (actionKey === 'activate_drawing_output_mapping') {
        const mapping = await this.registryService.activateMapping(
          scope,
          getInputString(request, 'mappingId') ?? requireTargetId(request),
          requireInputNumber(request, 'expectedRevision')
        )
        return {
          ...success('Drawing output mapping activated'),
          data: {
            categoryCode: mapping.categoryCode,
            mappingId: mapping.id,
            version: mapping.version,
            revision: mapping.revision
          }
        }
      }
      if (actionKey === 'retry_drawing_extraction') {
        const documentId = requireInputString(request, 'documentId')
        const run = await this.extractionService.rerun(documentId, scope)
        const queued = await this.extractionQueue.enqueueDispatch(
          { documentId, runId: requireId(run.id, 'run'), xpertId: context.hostId },
          scope
        )
        return {
          ...success('Drawing extraction rerun was created'),
          data: { documentId, runId: run.id, status: queued.status, queueJobId: queued.queueJobId }
        }
      }
      if (actionKey === 'correct_drawing_classification') {
        const documentId = requireInputString(request, 'documentId')
        const categoryCode = normalizeCategory(requireInputString(request, 'categoryCode'))
        const run = await this.extractionService.correctClassification(
          documentId,
          categoryCode,
          requireInputString(request, 'comment'),
          scope
        )
        const queued = await this.extractionQueue.enqueueDispatch(
          { documentId, runId: requireId(run.id, 'run'), xpertId: context.hostId },
          scope
        )
        return {
          ...success('Drawing classification correction was saved and re-extraction was queued'),
          data: {
            documentId,
            runId: run.id,
            categoryCode: run.categoryCode,
            registryVersion: run.registryVersion,
            status: queued.status,
            queueJobId: queued.queueJobId
          }
        }
      }
      if (actionKey === 'start_drawing_extraction') {
        const documentId = requireInputString(request, 'documentId')
        const runId = requireInputString(request, 'runId')
        const queued = await this.extractionQueue.enqueueDispatch(
          { documentId, runId, xpertId: context.hostId },
          scope
        )
        await this.drawingLibraryQueue?.enqueueWaitingMatches(documentId, runId, context.hostId, scope)
        return {
          ...success('Drawing extraction task queued'),
          data: { documentId, runId, status: queued.status, queueJobId: queued.queueJobId }
        }
      }
      if (actionKey === 'review_drawing_characteristic') {
        const result = await this.deliveryService.reviewCharacteristic(scope, {
          characteristicId: getInputString(request, 'characteristicId') ?? requireTargetId(request),
          decision: normalizeReviewDecision(requireInputString(request, 'decision')),
          displayValue: getInputString(request, 'displayValue'),
          unit: getInputString(request, 'unit'),
          comment: getInputString(request, 'comment')
        })
        if (result.documentId && result.runId) {
          await this.drawingLibraryQueue?.enqueueIndex(
            { documentId: result.documentId, runId: result.runId, xpertId: context.hostId },
            scope
          )
        }
        return {
          ...success('Drawing characteristic reviewed'),
          data: {
            characteristicId: result.id,
            documentId: result.documentId,
            runId: result.runId,
            status: result.status
          }
        }
      }
      if (actionKey === 'bulk_confirm_drawing_characteristics') {
        const result = await this.deliveryService.bulkConfirm(
          scope,
          requireInputStringArray(request, 'characteristicIds')
        )
        await Promise.all(
          result.affectedRuns.map(({ documentId, runId }) =>
            this.drawingLibraryQueue?.enqueueIndex({ documentId, runId, xpertId: context.hostId }, scope)
          )
        )
        return { ...success('Drawing characteristics batch confirmed'), data: result }
      }
      if (actionKey === 'resolve_drawing_review_issue') {
        const issue = await this.deliveryService.resolveIssue(
          scope,
          getInputString(request, 'issueId') ?? requireTargetId(request),
          requireInputString(request, 'decision') === 'rejected' ? 'rejected' : 'resolved',
          getInputString(request, 'comment'),
          {
            displayValue: getInputString(request, 'displayValue'),
            unit: getInputString(request, 'unit')
          }
        )
        return {
          ...success('Drawing review issue resolved'),
          data: { issueId: issue.id, documentId: issue.documentId, runId: issue.runId, status: issue.status }
        }
      }
      if (actionKey === 'review_drawing_attribute_proposal') {
        const proposal = await this.registryService.reviewProposal(
          scope,
          getInputString(request, 'proposalId') ?? requireTargetId(request),
          requireInputString(request, 'decision') === 'rejected' ? 'rejected' : 'approved',
          getInputString(request, 'comment')
        )
        return {
          ...success('Drawing attribute proposal reviewed'),
          data: { proposalId: proposal.id, status: proposal.status }
        }
      }
      if (actionKey === 'merge_drawing_attribute_proposal') {
        const proposal = await this.registryService.mergeProposal(
          scope,
          getInputString(request, 'proposalId') ?? requireTargetId(request),
          requireInputString(request, 'attributeCode'),
          getInputString(request, 'comment')
        )
        return {
          ...success('Drawing attribute proposal merged into an existing attribute'),
          data: {
            proposalId: proposal.id,
            categoryCode: proposal.categoryCode,
            attributeCode: proposal.linkedAttributeCode,
            status: proposal.status
          }
        }
      }
      if (actionKey === 'publish_drawing_attribute_proposal') {
        const result = await this.registryService.publishProposal(
          scope,
          getInputString(request, 'proposalId') ?? requireTargetId(request),
          readRegistryDefinition(request)
        )
        return {
          ...success('Drawing attribute proposal published as a new registry version'),
          data: { proposalId: result.proposal.id, categoryCode: result.category.code, version: result.version }
        }
      }
      if (actionKey === 'activate_drawing_registry_version') {
        const category = await this.registryService.activateVersion(
          scope,
          normalizeCategory(requireInputString(request, 'categoryCode')),
          requireInputString(request, 'version')
        )
        return {
          ...success('Drawing registry version activated'),
          data: { categoryCode: category.code, version: category.activeVersion }
        }
      }
      if (actionKey === 'sync_drawing_registry') {
        const result = await this.registryService.syncOntology(
          scope,
          normalizeCategory(requireInputString(request, 'categoryCode'))
        )
        return { ...success('Drawing registry synchronized'), data: result }
      }
      if (actionKey === 'submit_drawing_batch_standardization') {
        if (!this.standardizationOrchestrator) throw new Error('Drawing material standardization is unavailable')
        const result = await this.standardizationOrchestrator.submit(scope, requireInputString(request, 'batchId'))
        return {
          ...success('Drawing material snapshot submitted for ontology standardization'),
          data: {
            standardizationCaseId: result.id,
            importBatchId: result.importBatchId,
            sourceRecordIds: result.sourceRecordIds,
            status: result.status,
            materialCount: result.materialCount,
            evidenceCount: result.evidenceCount
          }
        }
      }
      if (actionKey === 'export_drawing_characteristics_excel') {
        return this.exportExcel(context, scope, request)
      }
      if (actionKey === 'delete_drawing_document') {
        const result = await this.extractionService.deleteDocument(requireInputString(request, 'documentId'), scope)
        const deletedFiles = await this.deleteWorkspaceFiles(result.fileRefs)
        return {
          ...success('Drawing task and related plugin data deleted'),
          data: { ...result, deletedFiles }
        }
      }
      if (actionKey === 'resolve_drawing_source_file') {
        const data = await this.deliveryService.getDocumentFileReference(
          scope,
          requireInputString(request, 'documentId')
        )
        const documentId = requireInputString(request, 'documentId')
        const file = {
          id: documentId,
          fileKey: drawingSourceFileKey(documentId),
          targetId: documentId,
          name: data.fileName,
          mimeType: data.mimeType,
          size: data.size
        }
        return { ...success('Drawing source file resolved'), refresh: false, data: { ...data, file } }
      }
      return failure('Unsupported action')
    } catch (error) {
      if (error instanceof DrawingBatchEditConflictError) {
        return failure(error.message, {
          errorCode: error.errorCode,
          currentBatchRevision: error.currentBatchRevision,
          conflicts: error.conflicts
        })
      }
      if (error instanceof DrawingSourceFileUnavailableError) {
        return failure(error.message, { errorCode: error.errorCode })
      }
      return failure(error instanceof Error ? error.message : 'Drawing characteristic action failed')
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    const drawingUpload = viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY
      && (actionKey === 'upload_drawing_file' || actionKey === 'upload_drawing_similarity_query')
    const priceUpload = viewKey === BOM_MATERIAL_PRICE_LIST_VIEW_KEY
      && actionKey === 'upload_material_price_list'
    const registryUpload = viewKey === BOM_DRAWING_MATERIAL_VIEW_KEY
      && actionKey === 'preview_drawing_registry_excel_import'
    if (!drawingUpload && !priceUpload && !registryUpload)
      return failure('Unsupported file action')
    const scope = scopeFromContext(context)
    try {
      if (actionKey === 'upload_material_price_list') {
        const result = await this.requirePricingService().importPriceWorkbook(
          scope,
          { buffer: file.buffer, originalname: file.originalname },
          {
            name: getInputString(request, 'priceListName'),
            currency: getInputString(request, 'currency'),
            externalSystem: getInputString(request, 'externalSystem')
          }
        )
        return { ...success('Material price list imported'), data: result }
      }
      if (actionKey === 'preview_drawing_registry_excel_import') {
        const result = await this.requireRegistryExcelImportService().preview(
          scope,
          { buffer: file.buffer, originalname: file.originalname },
          'workbench'
        )
        return { ...success('Drawing Registry Excel differences previewed'), refresh: false, data: result }
      }
      const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
      if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
      const fileName = file.originalname?.trim() || 'drawing.pdf'
      const mimeType = file.mimetype?.trim() || inferMimeType(fileName)
      const sha256 = createHash('sha256').update(file.buffer).digest('hex')
      const similarityQuery = actionKey === 'upload_drawing_similarity_query'
      if (similarityQuery) {
        const duplicate = await this.requireDrawingLibraryService().findExactDuplicate(scope, sha256)
        if (duplicate) {
          const search = await this.requireDrawingLibraryService().createExactDuplicateSearch(scope, duplicate)
          return {
            ...success('An identical drawing already exists in the library'),
            data: {
              documentId: duplicate.id,
              runId: duplicate.latestRunId,
              searchId: search.id,
              status: search.status,
              exactDuplicate: true
            }
          }
        }
      }
      const uploaded = await workspaceFiles.uploadBuffer({
        tenantId: context.tenantId,
        userId: context.userId,
        catalog: 'xperts',
        xpertId: context.hostId,
        isolateByUser: false,
        buffer: file.buffer,
        originalName: fileName,
        mimeType,
        size: file.size ?? file.buffer.length,
        folder: `files/drawing-material/${randomUUID()}`
      })
      const fileRef: WorkspacePortableFileReference = {
        source: 'platform.workspace.files',
        filePath: uploaded.filePath,
        workspacePath: uploaded.workspacePath,
        catalog: 'xperts',
        xpertId: context.hostId,
        tenantId: context.tenantId,
        userId: context.userId,
        isolateByUser: false,
        originalName: fileName,
        name: uploaded.name,
        mimeType: uploaded.mimeType ?? mimeType,
        size: uploaded.size ?? file.buffer.length
      }
      const started = await this.extractionService.beginExtraction(
        {
          fileName,
          mimeType,
          size: file.size ?? file.buffer.length,
          materialNo: getInputString(request, 'materialNo'),
          fileRef,
          sha256
        },
        scope
      )
      const documentId = requireId(started.document.id, 'document')
      const runId = requireId(started.run.id, 'run')
      const batchId = getActionString(request, 'batchId')
      const batchLink = batchId
        ? await this.requireBatchService().attachUploadedDocument(scope, batchId, documentId)
        : undefined
      if (started.document.format !== 'pdf') {
        return { ...success('CAD drawing retained as unsupported'), data: { documentId, runId, status: 'unsupported' } }
      }
      const search = similarityQuery
        ? await this.requireDrawingLibraryService().createSearch(scope, documentId, runId)
        : undefined
      try {
        const understood = await workspaceFiles.understandFile({
          tenantId: context.tenantId,
          userId: context.userId,
          catalog: 'xperts',
          xpertId: context.hostId,
          isolateByUser: false,
          filePath: uploaded.filePath,
          originalName: fileName,
          mimeType,
          size: uploaded.size ?? file.buffer.length,
          purpose: 'workspace',
          parseMode: 'deep',
          conversationId: null,
          threadId: null
        })
        await this.extractionService.attachFileUnderstanding(documentId, scope, {
          understoodFileId: understood.id,
          fileAssetId: understood.fileAssetId
        })
      } catch (error) {
        await this.extractionService.reportFailure(
          documentId,
          runId,
          scope,
          'file_understanding_failed',
          safeError(error)
        )
        if (search) {
          await this.requireDrawingLibraryService().failSearch(
            scope,
            search.id,
            'file_understanding_failed',
            safeError(error)
          )
        }
        throw error
      }
      const autoDispatch = this.registryService.getConfig(scope).autoDispatch
      const queued = autoDispatch
        ? await this.extractionQueue.enqueueDispatch({ documentId, runId, xpertId: context.hostId }, scope)
        : started.run
      const matchJob = search && autoDispatch
        ? await this.requireDrawingLibraryQueue().enqueueMatch(
            { documentId, runId, searchId: search.id, xpertId: context.hostId },
            scope,
            5_000
          )
        : undefined
      return {
        ...success('Drawing uploaded and extraction created'),
        data: {
          documentId,
          runId,
          materialNo: started.document.materialNo,
          status: queued.status,
          queueJobId: queued.queueJobId,
          batchId: batchLink?.batch.id,
          batchName: batchLink?.batch.name,
          batchRevision: batchLink?.batch.batchRevision,
          batchAddedCount: batchLink?.addedCount,
          batchSkippedCount: batchLink?.skippedCount,
          searchId: search?.id,
          similarityStatus: search?.status,
          similarityQueueJobId: matchJob?.jobId
        }
      }
    } catch (error) {
      return failure(error instanceof Error ? error.message : 'Drawing upload failed')
    }
  }

  private async exportExcel(
    context: XpertResolvedViewHostContext,
    scope: DrawingScope,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.deliveryService.createExcelExport(
      scope,
      requireInputString(request, 'documentId'),
      requireInputString(request, 'runId'),
      {
        factory: getInputString(request, 'factory') ?? null,
        owner: getInputString(request, 'owner') ?? null,
        createdAt: getInputString(request, 'createdAt') ?? null
      }
    )
    try {
      const uploaded = await workspaceFiles.uploadBuffer({
        tenantId: context.tenantId,
        userId: context.userId,
        catalog: 'xperts',
        xpertId: context.hostId,
        isolateByUser: false,
        buffer: created.buffer,
        originalName: created.fileName,
        mimeType: XLSX_MIME_TYPE,
        folder: 'exports/drawing-material'
      })
      const fileRef: WorkspacePortableFileReference = {
        source: 'platform.workspace.files',
        filePath: uploaded.filePath,
        workspacePath: uploaded.workspacePath,
        catalog: 'xperts',
        xpertId: context.hostId,
        tenantId: context.tenantId,
        userId: context.userId,
        isolateByUser: false,
        originalName: created.fileName,
        name: uploaded.name,
        mimeType: uploaded.mimeType,
        size: uploaded.size ?? created.buffer.length
      }
      const file = this.fileDescriptorFromWorkspaceFile(uploaded, {
        name: created.fileName,
        mimeType: XLSX_MIME_TYPE,
        size: uploaded.size ?? created.buffer.length
      })
      await this.deliveryService.completeExcelDelivery(scope, requireId(created.delivery.id, 'delivery'), {
        status: 'succeeded',
        fileRef
      })
      return {
        ...success('Confirmed drawing characteristics exported'),
        refresh: true,
        data: { deliveryId: created.delivery.id, fileRef, file }
      }
    } catch (error) {
      await this.deliveryService.completeExcelDelivery(scope, requireId(created.delivery.id, 'delivery'), {
        status: 'failed',
        errorMessage: safeError(error)
      })
      throw error
    }
  }

  private async exportPriceListTemplate(
    context: XpertResolvedViewHostContext,
    locale?: string | null
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.requirePricingService().createPriceListImportTemplate(locale)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      folder: 'templates/material-price-list'
    })
    const file = this.fileDescriptorFromWorkspaceFile(uploaded, {
      name: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: uploaded.size ?? created.buffer.length
    })
    return {
      ...success('Material price import template created'),
      refresh: false,
      data: { file }
    }
  }

  private async exportRegistryExcelTemplate(
    context: XpertResolvedViewHostContext,
    locale?: string | null
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.requireRegistryExcelImportService().createTemplate(locale)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      folder: 'templates/drawing-material-registry'
    })
    const file = this.fileDescriptorFromWorkspaceFile(uploaded, {
      name: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: uploaded.size ?? created.buffer.length
    })
    return {
      ...success('Drawing Registry profile import template created'),
      refresh: false,
      data: { file }
    }
  }

  private async exportBatchMatrixExcel(
    context: XpertResolvedViewHostContext,
    scope: DrawingScope,
    batchId: string,
    input: { categoryCode?: string; registryVersion?: string; locale?: string | null }
  ): Promise<XpertViewActionResult> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const created = await this.requireBatchService().createMatrixExcel(scope, batchId, input)
    const uploaded = await workspaceFiles.uploadBuffer({
      tenantId: context.tenantId,
      userId: context.userId,
      catalog: 'xperts',
      xpertId: context.hostId,
      isolateByUser: false,
      buffer: created.buffer,
      originalName: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      folder: 'exports/drawing-material-library'
    })
    const fileRef: WorkspacePortableFileReference = {
      source: 'platform.workspace.files',
      filePath: uploaded.filePath,
      workspacePath: uploaded.workspacePath,
      catalog: 'xperts',
      xpertId: context.hostId,
      tenantId: context.tenantId,
      userId: context.userId,
      isolateByUser: false,
      originalName: created.fileName,
      name: uploaded.name,
      mimeType: uploaded.mimeType,
      size: uploaded.size ?? created.buffer.length
    }
    const file = this.fileDescriptorFromWorkspaceFile(uploaded, {
      name: created.fileName,
      mimeType: XLSX_MIME_TYPE,
      size: uploaded.size ?? created.buffer.length
    })
    return {
      ...success('Material library matrix exported'),
      refresh: false,
      data: { batchId, fileRef, file }
    }
  }

  private requireBatchService(): DrawingRecognitionBatchService {
    if (!this.batchService) throw new Error('Drawing batch service is not available')
    return this.batchService
  }

  private requireDrawingLibraryService(): DrawingLibraryService {
    if (!this.drawingLibraryService) throw new Error('Drawing library service is not available')
    return this.drawingLibraryService
  }

  private requireDrawingLibraryQueue(): DrawingLibraryQueueService {
    if (!this.drawingLibraryQueue) throw new Error('Drawing library queue is not available')
    return this.drawingLibraryQueue
  }

  private requirePricingService(): DrawingMaterialPricingService {
    if (!this.pricingService) throw new Error('Drawing material pricing service is not available')
    return this.pricingService
  }

  private requireRegistryExcelImportService(): DrawingRegistryExcelImportService {
    if (!this.registryExcelImportService) throw new Error('Drawing Registry Excel import service is not available')
    return this.registryExcelImportService
  }

  private async deleteWorkspaceFiles(
    fileRefs: WorkspacePortableFileReference[]
  ): Promise<Array<{ filePath?: string; deleted: boolean; errorMessage?: string }>> {
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles?.deleteFile) return []
    const uniqueRefs = [...new Map(fileRefs.map((fileRef) => [fileRef.filePath ?? JSON.stringify(fileRef), fileRef])).values()]
    const results: Array<{ filePath?: string; deleted: boolean; errorMessage?: string }> = []
    for (const fileRef of uniqueRefs) {
      try {
        await workspaceFiles.deleteFile(fileRef)
        results.push({ filePath: fileRef.filePath, deleted: true })
      } catch (error) {
        results.push({ filePath: fileRef.filePath, deleted: false, errorMessage: safeError(error) })
      }
    }
    return results
  }

  private fileDescriptorFromWorkspaceFile(
    file: WorkspaceFile,
    fallback: { name?: string; mimeType?: string; size?: number } = {}
  ): { id: string; fileKey: string; name: string; mimeType?: string; size?: number } {
    return {
      id: file.filePath,
      fileKey: file.filePath,
      name: fallback.name ?? file.name,
      mimeType: fallback.mimeType ?? file.mimeType,
      size: fallback.size ?? file.size
    }
  }

}

function drawingSourceFileKey(documentId: string): string {
  return `drawing-source:${documentId}`
}

function requireDrawingSourceFileKey(fileKey: string): string {
  const normalizedKey = fileKey.trim()
  if (!normalizedKey.startsWith('drawing-source:')) {
    throw new Error('Drawing source file key is invalid')
  }
  const documentId = normalizedKey.slice('drawing-source:'.length).trim()
  if (!documentId || documentId.includes('/') || documentId.includes('..')) {
    throw new Error('Drawing source file key is invalid')
  }
  return documentId
}

function requireWorkspacePathInFolders(fileKey: string, folders: readonly string[]): string {
  const normalizedKey = fileKey.trim()
  if (
    normalizedKey.includes('..')
    || !folders.some((folder) => normalizedKey.startsWith(`${folder}/`))
  ) {
    throw new Error('Workspace export file is not available for this view')
  }
  return normalizedKey
}

function xpertWorkspaceReference(
  context: XpertResolvedViewHostContext,
  filePath: string,
  fileName: string,
  mimeType: string
): WorkspacePortableFileReference {
  return {
    source: 'platform.workspace.files',
    filePath,
    workspacePath: filePath,
    tenantId: context.tenantId,
    userId: context.userId,
    catalog: 'xperts',
    scopeId: context.hostId,
    xpertId: context.hostId,
    isolateByUser: false,
    originalName: fileName,
    name: fileName,
    mimeType
  }
}

function scopeWorkspaceReference(
  reference: WorkspacePortableFileReference,
  context: XpertResolvedViewHostContext
): WorkspacePortableFileReference {
  if (reference.source !== 'platform.workspace.files') {
    throw new Error('Workspace file reference source is invalid')
  }
  if (reference.tenantId && reference.tenantId !== context.tenantId) {
    throw new Error('Workspace file belongs to another tenant')
  }
  if (reference.catalog && reference.catalog !== 'xperts') {
    throw new Error('Workspace file catalog is not available for this view')
  }
  if (reference.isolateByUser === true) {
    throw new Error('User-isolated Workspace file is not available for this view')
  }
  if (
    (reference.xpertId && reference.xpertId !== context.hostId)
    || (reference.scopeId && reference.scopeId !== context.hostId)
  ) {
    throw new ForbiddenException(drawingMaterialWorkspaceFileOwnerError(context.locale))
  }
  return {
    ...reference,
    tenantId: context.tenantId,
    userId: context.userId,
    catalog: 'xperts',
    scopeId: context.hostId,
    xpertId: context.hostId,
    isolateByUser: false
  }
}

function scopeFromContext(context: XpertResolvedViewHostContext): DrawingScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId ?? undefined,
    userId: context.userId,
    workspaceId: context.workspaceId ?? undefined,
    xpertId: context.hostId
  }
}

function normalizeTable(
  value?: string
):
  | 'documents'
  | 'characteristics'
  | 'issues'
  | 'registry'
  | 'proposals'
  | 'deliveries'
  | 'batches'
  | 'batch_matrix'
  | 'batch_edit_history'
  | 'drawing_library'
  | 'drawing_library_detail'
  | 'drawing_similarity_searches'
  | 'drawing_similarity_search_detail'
  | 'price_lists'
  | 'material_prices' {
  return value === 'characteristics' ||
    value === 'issues' ||
    value === 'registry' ||
    value === 'proposals' ||
    value === 'deliveries' ||
    value === 'batches' ||
    value === 'batch_matrix' ||
    value === 'batch_edit_history' ||
    value === 'drawing_library' ||
    value === 'drawing_library_detail' ||
    value === 'drawing_similarity_searches' ||
    value === 'drawing_similarity_search_detail' ||
    value === 'price_lists' ||
    value === 'material_prices'
    ? value
    : 'documents'
}

function parseDrawingLibraryFilters(value?: string): DrawingLibraryAttributeFilter[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item): DrawingLibraryAttributeFilter[] => {
      if (!isRecord(item)) return []
      const attributeCode = readRecordString(item, 'attributeCode')
      const operator = readRecordString(item, 'operator')
      const filterValue = readRecordString(item, 'value')
      if (!attributeCode || !filterValue || !['eq', 'contains', 'gte', 'lte'].includes(operator ?? '')) return []
      return [{
        attributeCode,
        operator: operator as DrawingLibraryAttributeFilter['operator'],
        value: filterValue,
        unit: readRecordString(item, 'unit')
      }]
    })
  } catch {
    return []
  }
}

function normalizeCategory(value: string): DrawingMaterialCategoryCode {
  if (/^[a-z][a-z0-9_]*$/.test(value)) return value
  throw new Error('Drawing material category code is invalid')
}

function normalizeRegistryResource(value?: string): DrawingRegistryViewResource {
  if (
    value === 'overview' ||
    value === 'attributes' ||
    value === 'rules' ||
    value === 'versions' ||
    value === 'version_diff' ||
    value === 'mappings' ||
    value === 'sync_runs' ||
    value === 'audit' ||
    value === 'proposals'
  )
    return value
  return 'categories'
}

function normalizeReviewDecision(value: string): 'accept' | 'reject' | 'correct' {
  if (value === 'accept' || value === 'reject' || value === 'correct') return value
  throw new Error('Review decision must be accept, reject, or correct')
}

function normalizeCategoryStatus(value?: string): 'active' | 'inactive' | undefined {
  if (value === undefined) return undefined
  if (value === 'active' || value === 'inactive') return value
  throw new Error('Category status must be active or inactive')
}

function getStringParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
): string | undefined {
  const value = parameters?.[key]
  const normalized = Array.isArray(value) ? value[0] : value
  return typeof normalized === 'string' && normalized.trim() ? normalized.trim() : undefined
}

function requireStringParameter(
  parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined,
  key: string
): string {
  const value = getStringParameter(parameters, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

function getInputString(request: XpertViewActionRequest, key: string): string | undefined {
  const value = request.input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getActionString(request: XpertViewActionRequest, key: string): string | undefined {
  return getInputString(request, key) ?? getStringParameter(request.parameters, key)
}

function requireInputString(request: XpertViewActionRequest, key: string): string {
  const value = getInputString(request, key)
  if (!value) throw new Error(`${key} is required`)
  return value
}

function getInputNumber(request: XpertViewActionRequest, key: string): number | undefined {
  const value = request.input?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function requireInputNumber(request: XpertViewActionRequest, key: string): number {
  const value = getInputNumber(request, key)
  if (value === undefined) throw new Error(`${key} is required`)
  return value
}

function getInputBoolean(request: XpertViewActionRequest, key: string): boolean | undefined {
  const value = request.input?.[key]
  return typeof value === 'boolean' ? value : undefined
}

function requireInputStringArray(request: XpertViewActionRequest, key: string): string[] {
  const value = request.input?.[key]
  if (!Array.isArray(value)) throw new Error(`${key} must be an array`)
  const result = value
    .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    .map((item) => item.trim())
  if (!result.length) throw new Error(`${key} must contain at least one id`)
  return result
}

function readBatchEditChanges(request: XpertViewActionRequest): DrawingBatchEditChange[] {
  const values = request.input?.['changes']
  if (!Array.isArray(values) || !values.length) throw new Error('changes must contain at least one edit')
  return values.map((value) => {
    if (!isBatchEditRecord(value)) throw new Error('Every batch edit must be an object')
    if (value['kind'] === 'material_no') {
      return {
        kind: 'material_no',
        itemId: requireRecordString(value, 'itemId'),
        materialNo: requireRecordString(value, 'materialNo')
      }
    }
    if (value['kind'] !== 'characteristic') throw new Error('Unsupported batch edit kind')
    return {
      kind: 'characteristic',
      materialKey: requireRecordString(value, 'materialKey'),
      categoryCode: requireRecordString(value, 'categoryCode'),
      registryVersion: requireRecordString(value, 'registryVersion'),
      attributeCode: requireRecordString(value, 'attributeCode'),
      componentPath: optionalRecordString(value, 'componentPath'),
      displayValue: optionalRecordString(value, 'displayValue'),
      unit: optionalRecordString(value, 'unit'),
      selectedSourceCharacteristicId: optionalRecordString(value, 'selectedSourceCharacteristicId'),
      expectedRevision: optionalRecordNumber(value, 'expectedRevision'),
      comment: optionalRecordString(value, 'comment')
    }
  })
}

function isBatchEditRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireRecordString(value: Record<string, unknown>, key: string): string {
  const result = optionalRecordString(value, key)
  if (!result) throw new Error(`${key} is required`)
  return result
}

function optionalRecordString(value: Record<string, unknown>, key: string): string | undefined {
  const result = value[key]
  return typeof result === 'string' && result.trim() ? result.trim() : undefined
}

function optionalRecordNumber(value: Record<string, unknown>, key: string): number | undefined {
  const result = value[key]
  return typeof result === 'number' && Number.isFinite(result) ? result : undefined
}

function requireTargetId(request: XpertViewActionRequest): string {
  const value = request.targetId?.trim()
  if (!value) throw new Error('targetId is required')
  return value
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}

function success(message: string): XpertViewActionResult {
  return { success: true, refresh: true, message: localizedDrawingMaterialActionMessage(message) }
}

function failure(message: string, data?: Record<string, unknown>): XpertViewActionResult {
  return { success: false, message: localizedDrawingMaterialActionMessage(message), data }
}

function inferMimeType(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase()
  if (extension === 'pdf') return 'application/pdf'
  if (extension === 'dxf') return 'application/dxf'
  if (extension === 'dwg') return 'application/acad'
  return 'application/octet-stream'
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 2000) : 'Unknown drawing processing error'
}

function isWorkspaceFileMissingError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /(?:workspace|conversation) file not found/i.test(message)
}

function readRegistryDefinition(request: XpertViewActionRequest): {
  valueType: DrawingNormalizedValue['kind']
  defaultUnit?: string
  aliases: string[]
  enumValues?: { code: string; labels: string[] }[]
  rules: DrawingRegistryRule[]
} {
  const valueType = requireInputString(request, 'valueType')
  if (!isNormalizedValueKind(valueType)) throw new Error('valueType is not supported')
  const aliases = readInputStringArray(request, 'aliases')
  const enumValuesRaw =
    request.input?.['enumValues'] ?? parseOptionalJsonArray(getInputString(request, 'enumValuesJson'), 'enumValuesJson')
  const enumValues = Array.isArray(enumValuesRaw)
    ? enumValuesRaw.map((item) => {
        if (!isRecord(item) || typeof item['code'] !== 'string' || !Array.isArray(item['labels'])) {
          throw new Error('Each enumValues item requires code and labels')
        }
        const labels = item['labels'].filter(
          (label): label is string => typeof label === 'string' && Boolean(label.trim())
        )
        if (!labels.length) throw new Error('Each enum value requires at least one label')
        return { code: item['code'].trim(), labels }
      })
    : undefined
  const directRules = request.input?.['rules']
  const rulesJson = getInputString(request, 'rulesJson')
  const rules = Array.isArray(directRules)
    ? directRules.map(parseRegistryRule)
    : rulesJson
      ? parseRegistryRules(rulesJson)
      : []
  return { valueType, defaultUnit: getInputString(request, 'defaultUnit'), aliases, enumValues, rules }
}

function readRegistryAttributeInput(request: XpertViewActionRequest): DrawingRegistryAttributeInput {
  const base = readRegistryDefinition(request)
  const cardinality = getInputString(request, 'cardinality') ?? 'single'
  if (cardinality !== 'single' && cardinality !== 'repeatable')
    throw new Error('cardinality must be single or repeatable')
  return {
    id: getInputString(request, 'attributeId'),
    code: requireInputString(request, 'code'),
    label: requireInputString(request, 'name'),
    description: getInputString(request, 'description'),
    preciseLocation: getInputString(request, 'preciseLocation'),
    imageLookupMethod: getInputString(request, 'imageLookupMethod'),
    valueType: base.valueType,
    cardinality,
    componentType: getInputString(request, 'componentType'),
    defaultUnit: base.defaultUnit,
    allowedUnits: readInputStringArray(request, 'allowedUnits'),
    required: getInputBoolean(request, 'required') ?? false,
    active: getInputBoolean(request, 'active') ?? true,
    aliases: base.aliases,
    enumValues: base.enumValues,
    rules: base.rules,
    ontologyPropertyCode: getInputString(request, 'ontologyPropertyCode')
  }
}

function readMappingInput(request: XpertViewActionRequest): {
  name: string
  target: DrawingOutputMappingProfile['target']
  version: string
  templateRange?: string
  columns: DrawingOutputColumnMapping[]
  externalContextFields: string[]
  componentExpansionLimits?: { [componentType: string]: number }
} {
  const targetValue = requireInputString(request, 'target')
  if (targetValue !== 'excel' && targetValue !== 'material_master' && targetValue !== 'erp' && targetValue !== 'plm') {
    throw new Error('Output mapping target is invalid')
  }
  const rawColumns = request.input?.['columns']
  if (!Array.isArray(rawColumns)) throw new Error('columns must be an array')
  const columns = rawColumns.map((item): DrawingOutputColumnMapping => {
    if (!isRecord(item) || typeof item['column'] !== 'string' || typeof item['header'] !== 'string') {
      throw new Error('Each mapping column requires column and header')
    }
    const formatter = normalizeMappingFormatter(item['formatter'])
    return {
      column: item['column'].trim(),
      header: item['header'].trim(),
      attributeCode: readRecordString(item, 'attributeCode'),
      componentPath: readRecordString(item, 'componentPath'),
      externalContextKey: readRecordString(item, 'externalContextKey'),
      formatter
    }
  })
  const rawLimits = request.input?.['componentExpansionLimits']
  let componentExpansionLimits: { [componentType: string]: number } | undefined
  if (rawLimits !== undefined) {
    if (!isRecord(rawLimits)) throw new Error('componentExpansionLimits must be an object')
    componentExpansionLimits = {}
    for (const [key, value] of Object.entries(rawLimits)) {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
        throw new Error(`Component expansion limit '${key}' must be a positive integer`)
      }
      componentExpansionLimits[key] = value
    }
  }
  return {
    name: requireInputString(request, 'name'),
    target: targetValue,
    version: requireInputString(request, 'version'),
    templateRange: getInputString(request, 'templateRange'),
    columns,
    externalContextFields: readInputStringArray(request, 'externalContextFields'),
    componentExpansionLimits
  }
}

function normalizeMappingFormatter(value: unknown): DrawingOutputColumnMapping['formatter'] {
  if (value === undefined) return undefined
  if (
    value === 'plain' ||
    value === 'boolean_cn' ||
    value === 'dimension' ||
    value === 'tolerance' ||
    value === 'joined_notes'
  )
    return value
  throw new Error(`Unsupported mapping formatter '${String(value)}'`)
}

function parseOptionalJsonArray(value: string | undefined, label: string): unknown[] | undefined {
  if (!value) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error(`${label} must be valid JSON`)
  }
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON array`)
  return parsed
}

function parseRegistryRules(value: string): DrawingRegistryRule[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('rulesJson must be a valid JSON array')
  }
  if (!Array.isArray(parsed)) throw new Error('rulesJson must be a JSON array')
  return parsed.map(parseRegistryRule)
}

function parseRegistryRule(value: unknown): DrawingRegistryRule {
  if (!isRecord(value) || typeof value['type'] !== 'string') throw new Error('Registry rule requires a type')
  if (value['type'] === 'unit_conversion') {
    return {
      type: 'unit_conversion',
      from: requiredRecordString(value, 'from'),
      to: requiredRecordString(value, 'to'),
      multiplier: requiredRecordNumber(value, 'multiplier')
    }
  }
  if (value['type'] === 'enum_mapping') {
    const mapping = value['mapping']
    if (!isRecord(mapping)) throw new Error('enum_mapping requires a mapping object')
    const normalized: { [raw: string]: string } = {}
    Object.entries(mapping).forEach(([key, item]) => {
      if (typeof item !== 'string') throw new Error('enum_mapping values must be strings')
      normalized[key] = item
    })
    return { type: 'enum_mapping', mapping: normalized }
  }
  if (value['type'] === 'compare') {
    const operator = requiredRecordString(value, 'operator')
    if (!['lt', 'lte', 'eq', 'gte', 'gt'].includes(operator)) throw new Error('compare operator is invalid')
    const right = value['right']
    if (typeof right !== 'string' && typeof right !== 'number')
      throw new Error('compare right must be a string or number')
    return {
      type: 'compare',
      left: requiredRecordString(value, 'left'),
      operator: operator as 'lt' | 'lte' | 'eq' | 'gte' | 'gt',
      right,
      message: requiredRecordString(value, 'message')
    }
  }
  if (value['type'] === 'count') {
    const operator = requiredRecordString(value, 'operator')
    if (!['eq', 'lte', 'gte'].includes(operator)) throw new Error('count operator is invalid')
    return {
      type: 'count',
      componentType: requiredRecordString(value, 'componentType'),
      operator: operator as 'eq' | 'lte' | 'gte',
      expectedAttribute: requiredRecordString(value, 'expectedAttribute'),
      message: requiredRecordString(value, 'message')
    }
  }
  if (value['type'] === 'sum') {
    return {
      type: 'sum',
      sources: requiredRecordStringArray(value, 'sources'),
      target: requiredRecordString(value, 'target'),
      tolerance: typeof value['tolerance'] === 'number' ? value['tolerance'] : undefined,
      message: requiredRecordString(value, 'message')
    }
  }
  if (value['type'] === 'derive') {
    const operation = requiredRecordString(value, 'operation')
    if (!['copy', 'sum', 'count'].includes(operation)) throw new Error('derive operation is invalid')
    return {
      type: 'derive',
      operation: operation as 'copy' | 'sum' | 'count',
      sources: requiredRecordStringArray(value, 'sources'),
      target: requiredRecordString(value, 'target'),
      unit: typeof value['unit'] === 'string' ? value['unit'] : undefined
    }
  }
  throw new Error(`Unsupported registry rule type '${value['type']}'`)
}

function isNormalizedValueKind(value: string): value is DrawingNormalizedValue['kind'] {
  return ['string', 'number', 'boolean', 'enum', 'dimension', 'tolerance', 'object', 'list'].includes(value)
}

function isRecord(value: unknown): value is { [key: string]: unknown } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readInputStringArray(request: XpertViewActionRequest, key: string): string[] {
  const value = request.input?.[key]
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
        .map((item) => item.trim())
    : []
}

function readOptionalInputStringArray(request: XpertViewActionRequest, key: string): string[] | undefined {
  return request.input?.[key] === undefined ? undefined : readInputStringArray(request, key)
}

function readRecordString(value: { [key: string]: unknown }, key: string): string | undefined {
  const item = value[key]
  return typeof item === 'string' && item.trim() ? item.trim() : undefined
}

function requiredRecordString(value: { [key: string]: unknown }, key: string): string {
  const item = value[key]
  if (typeof item !== 'string' || !item.trim()) throw new Error(`Registry rule '${key}' must be a string`)
  return item.trim()
}

function requiredRecordNumber(value: { [key: string]: unknown }, key: string): number {
  const item = value[key]
  if (typeof item !== 'number' || !Number.isFinite(item)) throw new Error(`Registry rule '${key}' must be a number`)
  return item
}

function requiredRecordStringArray(value: { [key: string]: unknown }, key: string): string[] {
  const item = value[key]
  if (!Array.isArray(item)) throw new Error(`Registry rule '${key}' must be a string array`)
  const result = item
    .filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
    .map((entry) => entry.trim())
  if (!result.length) throw new Error(`Registry rule '${key}' must not be empty`)
  return result
}

async function readPackageFile(packageName: string, relativePath: string): Promise<string> {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}

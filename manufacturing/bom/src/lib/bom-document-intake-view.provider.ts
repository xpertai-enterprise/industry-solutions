import { Inject, Injectable, Optional } from '@nestjs/common'
import { readFile } from 'fs/promises'
import { createRequire } from 'module'
import { dirname, join, posix as posixPath } from 'path'
import {
  I18nObject,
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
import {
  AgentMiddlewareRuntimeCapabilityRegistry,
  AssistantTaskRuntimeCapability,
  FileRuntimeCapability,
  IXpertViewExtensionProvider,
  KnowledgebaseDocumentsRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider,
  WorkspaceFilesRuntimeCapability,
  WorkspacePortableFileReference,
  XpertViewFileActionFile,
  XpertViewFileResource,
  XPERT_RUNTIME_CAPABILITIES_TOKEN
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_CONTRACT_PROCESSING_TOOL_NAMES,
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_CONFIG_REMOTE_ENTRY_KEY,
  BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
  BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY,
  BOM_DOCUMENT_INTAKE_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY,
  BOM_MATERIAL_MASTER_ADMIN_FEATURE,
  BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES,
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REFERENCE_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_REFERENCE_LIBRARY_TOOL_NAMES,
  BOM_REFERENCE_LIBRARY_VIEW_KEY,
  BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
  BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES,
  BOM_PRODUCT_PROFILE_DOCUMENT_TYPE,
  BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY,
  BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_TOOL_NAMES,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PRODUCT_PROFILE_VIEW_KEY,
  BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY,
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY,
  BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY,
  BOM_TECHNICAL_NOTICE_TOOL_NAMES,
  BOM_TECHNICAL_NOTICE_VIEW_KEY,
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  bomArtifactName,
  bomArtifactSlug
} from './constants'
import { BomContractDocumentService } from './bom-contract-document.service'
import { BomContractProductMatcherService } from './bom-contract-product-matcher.service'
import { BomDocumentIntakeConfigService } from './bom-document-intake-config.service'
import { BomDocumentIntakeService } from './bom-document-intake.service'
import { repairBomFileNameEncoding } from './bom-file-name'
import { BomMaterialExcelImportService } from './bom-material-excel-import.service'
import { BomMaterialItemService } from './bom-material-item.service'
import { PbomUnderstandingService } from './pbom-understanding.service'
import { PbomProfileReviewService } from './pbom-profile-review.service'
import { BomPbomGenerationService } from './bom-pbom-generation.service'
import { BomReferenceLibraryService } from './bom-reference-library.service'
import { BomTechnicalNoticeService } from './bom-technical-notice.service'
import { BomMaterialItem, BomProductProfile } from './entities'
import {
  BomContractReferenceBindingMode,
  BomContractSourceDocument,
  BomDocumentScope,
  BomKnowledgebaseRetrievalMode,
  BomMaterialCharacteristic,
  BomMaterialMasterMergeSource,
  BomMaterialMasterProfilePatch,
  BomMaterialMasterStatus,
  BomProductProfileBasicAttribute,
  BomProductProfileStatus,
  BomTechnicalNoticeLineReviewStatus,
  MatchContractProductsInput
} from './types'

const requireFromHere = createRequire(__filename)
const text = (en_US: string, zh_Hans: string): I18nObject => ({ en_US, zh_Hans })
const WORKBENCH_FILE_OPEN_COMMAND = 'workbench.file.open'
const RESOLVE_SOURCE_DOCUMENT_FILE_ACTION = 'resolve_source_document_file'
const PBOM_TEMPLATE_FOLDER = 'exports/pbom-library/templates'
const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const DOWNLOAD_FILE_ACCESS: XpertViewFileAccessDefinition = { purposes: ['download'] }
const BOM_PRODUCT_PROFILE_VIEW_ACTION_KEYS = new Set([
  'refresh',
  'delete_manual_product_profile',
  'upsert_manual_product_profile',
  'upsert_material_master',
  'confirm_material_master_merge',
  'unmerge_material_master',
  'get_material_master_merge_group',
  'search_standard_material_masters',
  'prepare_material_master_similarity_ai_chat_message',
  'mark_material_master_similarity_dispatched',
  'mark_material_master_similarity_failed',
  'get_material_master_similarity_review',
  'reindex_material_masters_to_knowledgebase'
])
const BOM_PBOM_LIBRARY_VIEW_ACTION_KEYS = new Set([
  'refresh',
  'download_material_excel_template',
  'delete_material_tree',
  'upsert_manual_product_profile',
  'prepare_imported_bom_profile_ai_understanding_chat_message',
  'mark_imported_bom_profile_understanding_dispatched',
  'mark_imported_bom_profile_understanding_failed',
  'review_imported_bom_profile_attributes',
  'activate_imported_bom_profile',
  'index_imported_boms_to_knowledgebase'
])
const BOM_MATERIAL_MASTER_GOVERNANCE_VIEW_ACTION_KEYS = new Set([
  'confirm_material_master_merge',
  'search_standard_material_masters'
])
const BOM_TECHNICAL_NOTICE_VIEW_ACTION_KEYS = new Set([
  'refresh',
  'prepare_technical_notice_original_bom_ai_chat_message',
  'match_technical_notice_materials',
  'review_technical_notice_line',
  'get_technical_notice_material_match_detail',
  'confirm_material_master_merge',
  'search_standard_material_masters'
])
const BOM_PBOM_LIBRARY_FILE_ACTION_KEYS = new Set(['preview_material_excel', 'commit_material_excel'])
const BOM_REVIEW_VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6"/><path d="M9 2h6a2 2 0 0 1 2 2v2h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1V4a2 2 0 0 1 2-2Z"/><path d="M8 12h8"/><path d="M8 16h8"/></svg>',
  alt: 'BOM Review'
} satisfies IconDefinition
const BOM_CONFIG_VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h4"/><path d="M12 7h8"/><circle cx="10" cy="7" r="2"/><path d="M4 17h8"/><path d="M16 17h4"/><circle cx="14" cy="17" r="2"/></svg>',
  alt: 'BOM Algorithm Config'
} satisfies IconDefinition
const BOM_REFERENCE_LIBRARY_VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h7a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4Z"/><path d="M20 4h-7a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h7Z"/><path d="M8 8h3"/><path d="M8 12h3"/><path d="M16 8h1"/><path d="M16 12h1"/></svg>',
  alt: 'Technical Agreement Library'
} satisfies IconDefinition
const BOM_PRODUCT_PROFILE_VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16"/><path d="M4 18h16"/><path d="M7 6v12"/><path d="M17 6v12"/><path d="M9 10h6"/><path d="M9 14h6"/><circle cx="7" cy="6" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
  alt: 'Data Maintenance'
} satisfies IconDefinition
const BOM_TECHNICAL_NOTICE_VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h8l4 4v14H7z"/><path d="M15 3v5h5"/><path d="M4 7v14h3"/><path d="M10 13h7"/><path d="M10 17h5"/><path d="M10 9h2"/></svg>',
  alt: 'Technical Notice'
} satisfies IconDefinition

const saveConfigInputSchema = {
  type: 'object',
  properties: {
    yaml: {
      type: 'string',
      title: text('YAML', 'YAML配置')
    }
  },
  required: ['yaml']
} satisfies JsonSchemaObjectType

const editChangeInputSchema = {
  type: 'object',
  properties: {
    beforeCode: {
      type: 'string',
      title: text('Before Code', '变更前编码')
    },
    afterCode: {
      type: 'string',
      title: text('After Code', '变更后编码')
    },
    quantity: {
      type: 'string',
      title: text('Quantity', '数量')
    },
    reviewComment: {
      type: 'string',
      title: text('Review Comment', '审核备注')
    }
  }
} satisfies JsonSchemaObjectType

const rejectChangeInputSchema = {
  type: 'object',
  properties: {
    reviewComment: {
      type: 'string',
      title: text('Reject Reason', '拒绝原因')
    }
  }
} satisfies JsonSchemaObjectType

const reviewTechnicalDifferenceInputSchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['confirmed', 'ignored', 'needs_correction', 'pending'],
      title: text('Status', '状态')
    },
    reviewComment: {
      type: 'string',
      title: text('Review Comment', '审核备注')
    }
  },
  required: ['status']
} satisfies JsonSchemaObjectType

const manualProductProfileInputSchema = {
  type: 'object',
  properties: {
    profileId: {
      type: 'string',
      title: text('Profile ID', '画像ID')
    },
    profileKey: {
      type: 'string',
      title: text('Profile Key', '画像键')
    },
    title: {
      type: 'string',
      title: text('Title', '标题')
    },
    itemNumber: {
      type: 'string',
      title: text('Finished Product No.', '成品编码')
    },
    productCode: {
      type: 'string',
      title: text('Product Code', '产品代码')
    },
    version: {
      type: 'string',
      title: text('Version', '版本')
    },
    status: {
      type: 'string',
      enum: ['pending', 'confirmed', 'active', 'archived', 'failed'],
      title: text('Status', '状态')
    },
    summary: {
      type: 'string',
      title: text('Summary', '摘要')
    },
    sourceNote: {
      type: 'string',
      title: text('Source Note', '来源备注')
    },
    basicProfileText: {
      type: 'string',
      title: text('Basic Technical Attribute Profile', '基本技术属性画像')
    },
    relationProfileText: {
      type: 'string',
      title: text('BOM Component Hierarchy Relationship Profile', 'BOM组件层级关系画像')
    },
    tableProfileText: {
      type: 'string',
      title: text('BOM Component Hierarchy Table Profile', 'BOM组件层级表格画像')
    }
  },
  required: ['title']
} satisfies JsonSchemaObjectType

const materialMasterInputSchema = {
  type: 'object',
  properties: {
    materialId: {
      type: 'string',
      title: text('Material ID', '物料ID')
    },
    materialNo: {
      type: 'string',
      title: text('Material No.', '物料号')
    },
    materialName: {
      type: 'string',
      title: text('Material Name', '物料名称')
    },
    specification: {
      type: 'string',
      title: text('Specification', '规格型号')
    },
    category: {
      type: 'string',
      title: text('Category', '分类')
    },
    unit: {
      type: 'string',
      title: text('Unit', '单位')
    },
    status: {
      type: 'string',
      enum: ['active', 'inactive'],
      title: text('Status', '状态')
    },
    isStandard: {
      type: 'boolean',
      title: text('Standard Material', '标准物料')
    },
    aliases: {
      type: 'array',
      items: { type: 'string' },
      title: text('Aliases', '别名')
    },
    keywords: {
      type: 'array',
      items: { type: 'string' },
      title: text('Keywords', '关键词')
    },
    characteristics: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string', title: 'Key' },
          label: { type: 'string', title: 'Label' },
          value: { type: 'string', title: 'Value' },
          unit: { type: 'string', title: 'Unit' },
          category: { type: 'string', title: 'Category' },
          source: { type: 'string', title: 'Source' }
        }
      },
      title: text('Characteristics', '特性')
    },
    description: {
      type: 'string',
      title: text('Description', '说明')
    },
    sourceNote: {
      type: 'string',
      title: text('Source Note', '来源备注')
    }
  }
} satisfies JsonSchemaObjectType

const confirmMaterialMasterMergeInputSchema = {
  type: 'object',
  properties: {
    standardMaterialMasterId: { type: 'string', title: text('Standard Material ID', '标准物料ID') },
    standardMaterialNo: { type: 'string', title: text('Standard Material No.', '标准物料号') },
    mergeMaterialMasterIds: {
      type: 'array',
      items: { type: 'string' },
      title: text('Merged Material IDs', '归并物料ID')
    },
    mergeMaterialNos: {
      type: 'array',
      items: { type: 'string' },
      title: text('Merged Material Nos.', '归并物料号')
    },
    reviewComment: { type: 'string', title: text('Review Comment', '审核备注') }
  }
} satisfies JsonSchemaObjectType

const unmergeMaterialMasterInputSchema = {
  type: 'object',
  properties: {
    mappingId: { type: 'string', title: text('Mapping ID', '映射ID') },
    materialMasterId: { type: 'string', title: text('Material ID', '物料ID') },
    materialNo: { type: 'string', title: text('Material No.', '物料号') },
    reviewComment: { type: 'string', title: text('Review Comment', '审核备注') }
  }
} satisfies JsonSchemaObjectType

const materialMasterSimilarityInputSchema = {
  type: 'object',
  properties: {
    materialMasterId: { type: 'string', title: text('Material ID', '物料ID') },
    materialNo: { type: 'string', title: text('Material No.', '物料号') },
    clientMessageId: { type: 'string', title: text('Client Message ID', '客户端消息ID') },
    conversationId: { type: 'string', title: text('Conversation ID', '会话ID') },
    threadId: { type: 'string', title: text('Thread ID', '线程ID') },
    errorMessage: { type: 'string', title: text('Error Message', '错误信息') },
    topK: { type: 'number', title: text('Top K', 'Top K') }
  }
} satisfies JsonSchemaObjectType

const reviewTechnicalNoticeLineInputSchema = {
  type: 'object',
  properties: {
    lineId: {
      type: 'string',
      title: text('Line ID', '明细ID')
    },
    reviewStatus: {
      type: 'string',
      enum: ['pending', 'confirmed', 'modified', 'rejected'],
      title: text('Review Status', '审核状态')
    },
    reviewComment: {
      type: 'string',
      title: text('Review Comment', '审核备注')
    },
    finalOriginalMaterialNo: {
      type: 'string',
      title: text('Final Original Material No.', '最终原物料号')
    },
    finalOriginalMaterialName: {
      type: 'string',
      title: text('Final Original Material Name', '最终原物料名称')
    },
    finalTargetMaterialNo: {
      type: 'string',
      title: text('Final Target Material No.', '最终目标物料号')
    },
    finalTargetMaterialName: {
      type: 'string',
      title: text('Final Target Material Name', '最终目标物料名称')
    },
    finalQuantity: {
      type: 'string',
      title: text('Final Quantity', '最终数量')
    },
    finalUnit: {
      type: 'string',
      title: text('Final Unit', '最终单位')
    },
    matchedMaterialMasterId: {
      type: 'string',
      title: text('Matched Material Master ID', '匹配物料ID')
    }
  },
  required: ['reviewStatus']
} satisfies JsonSchemaObjectType

const contractReparseInputSchema = {
  type: 'object',
  properties: {
    contractId: {
      type: 'string',
      title: text('Contract ID', '合同ID')
    },
    contractNo: {
      type: 'string',
      title: text('Contract No.', '合同编号')
    },
    reparseJobId: {
      type: 'string',
      title: text('Reparse Job ID', '重新解析任务ID')
    },
    referencePackageId: {
      type: 'string',
      title: text('Reference Package ID', '资料包ID')
    },
    referencePackageCode: {
      type: 'string',
      title: text('Reference Package Code', '资料包编号')
    },
    referencePackageVersion: {
      type: 'string',
      title: text('Reference Package Version', '资料包版本')
    },
    referenceBindingMode: {
      type: 'string',
      enum: ['uploaded_sources', 'reference_package', 'auto_matched', 'none'],
      title: text('Reference Binding Mode', '资料绑定方式')
    },
    forceReferencePackage: {
      type: 'boolean',
      title: text('Force Reference Package', '强制使用资料包')
    }
  }
} satisfies JsonSchemaObjectType

const generateContractPbomInputSchema = {
  type: 'object',
  properties: {
    contractId: {
      type: 'string',
      title: text('Contract ID', '合同ID')
    },
    contractNo: {
      type: 'string',
      title: text('Contract No.', '合同编号')
    },
    runId: {
      type: 'string',
      title: text('Match Run ID', '匹配运行ID')
    },
    force: {
      type: 'boolean',
      title: text('Force New Snapshot', '强制生成新快照')
    }
  }
} satisfies JsonSchemaObjectType

const prepareImportedBomUnderstandingInputSchema = {
  type: 'object',
  properties: {
    rootId: {
      type: 'string',
      title: text('Standard PBOM Root ID', '标准 PBOM 根节点ID')
    },
    superBomVersionId: {
      type: 'string',
      title: text('Published Super BOM Version ID', '已发布超级 BOM 版本ID')
    },
    limit: {
      type: 'number',
      title: text('PBOM Row Limit', 'PBOM 行数上限')
    }
  },
  required: ['rootId', 'superBomVersionId']
} satisfies JsonSchemaObjectType

const reviewImportedBomProfileAttributesInputSchema = {
  type: 'object',
  properties: {
    rootId: {
      type: 'string',
      title: text('Standard PBOM Root ID', '标准 PBOM 根节点ID')
    },
    attributeKeys: {
      type: 'array',
      items: { type: 'string' },
      title: text('Attribute Keys', '属性键')
    },
    decision: {
      type: 'string',
      enum: ['confirmed', 'pending'],
      title: text('Review Decision', '审核决定')
    }
  },
  required: ['rootId', 'attributeKeys', 'decision']
} satisfies JsonSchemaObjectType

const activateImportedBomProfileInputSchema = {
  type: 'object',
  properties: {
    rootId: {
      type: 'string',
      title: text('Standard PBOM Root ID', '标准 PBOM 根节点ID')
    }
  },
  required: ['rootId']
} satisfies JsonSchemaObjectType

const bindReferencePackageProfileInputSchema = {
  type: 'object',
  properties: {
    packageId: {
      type: 'string',
      title: text('Reference Package ID', '资料包ID')
    },
    productProfileId: {
      type: 'string',
      title: text('Product Profile ID', '画像ID')
    },
    profileKey: {
      type: 'string',
      title: text('Profile Key', '画像键')
    },
    rootId: {
      type: 'string',
      title: text('BOM Root ID', 'BOM根节点ID')
    }
  },
  required: ['packageId']
} satisfies JsonSchemaObjectType

const reviewReferenceRequirementInputSchema = {
  type: 'object',
  properties: {
    status: {
      type: 'string',
      enum: ['pending', 'confirmed', 'active', 'discarded'],
      title: text('Status', '状态')
    },
    reviewComment: {
      type: 'string',
      title: text('Review Comment', '审核备注')
    }
  },
  required: ['status']
} satisfies JsonSchemaObjectType

const finalizeReferencePackageInputSchema = {
  type: 'object',
  properties: {
    packageId: {
      type: 'string',
      title: text('Package ID', '资料包ID')
    },
    status: {
      type: 'string',
      enum: ['reviewing', 'active', 'archived', 'failed'],
      title: text('Status', '状态')
    },
    active: {
      type: 'boolean',
      title: text('Active', '设为启用')
    },
    reviewComment: {
      type: 'string',
      title: text('Review Comment', '审核备注')
    }
  }
} satisfies JsonSchemaObjectType

const reindexReferencePackageInputSchema = {
  type: 'object',
  properties: {
    packageId: {
      type: 'string',
      title: text('Package ID', '资料包ID')
    },
    knowledgebaseId: {
      type: 'string',
      title: text('Knowledgebase', '知识库')
    }
  }
} satisfies JsonSchemaObjectType

const updateReferencePackageKnowledgebaseInputSchema = {
  type: 'object',
  properties: {
    packageId: {
      type: 'string',
      title: text('Package ID', '资料包ID')
    },
    knowledgebaseId: {
      type: 'string',
      title: text('Knowledgebase', '知识库')
    }
  },
  required: ['knowledgebaseId']
} satisfies JsonSchemaObjectType

const deleteReferencePackageInputSchema = {
  type: 'object',
  properties: {
    packageId: {
      type: 'string',
      title: text('Package ID', '资料包ID')
    }
  }
} satisfies JsonSchemaObjectType

const deleteReferenceSourceDocumentInputSchema = {
  type: 'object',
  properties: {
    sourceDocumentId: {
      type: 'string',
      title: text('Source Document ID', '来源文件ID')
    }
  }
} satisfies JsonSchemaObjectType

const reprocessReferenceSourceDocumentInputSchema = {
  type: 'object',
  properties: {
    sourceDocumentId: {
      type: 'string',
      title: text('Source Document ID', '来源文件ID')
    }
  }
} satisfies JsonSchemaObjectType

const deleteReferenceRequirementInputSchema = {
  type: 'object',
  properties: {
    requirementId: {
      type: 'string',
      title: text('Requirement ID', '要求ID')
    }
  }
} satisfies JsonSchemaObjectType

const uploadReferencePackageInputSchema = {
  type: 'object',
  properties: {
    knowledgebaseId: {
      type: 'string',
      title: text('Knowledgebase', '知识库')
    },
    packageCode: {
      type: 'string',
      title: text('Package Code', '资料包编号')
    },
    name: {
      type: 'string',
      title: text('Package Name', '资料包名称')
    },
    customerName: {
      type: 'string',
      title: text('Customer', '客户')
    },
    projectNo: {
      type: 'string',
      title: text('Project No.', '项目号')
    },
    version: {
      type: 'string',
      title: text('Version', '版本')
    },
    description: {
      type: 'string',
      title: text('Description', '说明')
    }
  },
  required: ['knowledgebaseId']
} satisfies JsonSchemaObjectType

@Injectable()
@ViewExtensionProvider(BOM_DOCUMENT_INTAKE_PROVIDER_KEY)
export class BomDocumentIntakeViewProvider implements IXpertViewExtensionProvider {
  constructor(
    private readonly service: BomDocumentIntakeService,
    private readonly contractDocumentService: BomContractDocumentService,
    private readonly matcherService: BomContractProductMatcherService,
    private readonly materialExcelImportService: BomMaterialExcelImportService,
    private readonly materialItemService: BomMaterialItemService,
    private readonly pbomGenerationService: BomPbomGenerationService,
    private readonly technicalNoticeService: BomTechnicalNoticeService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry,
    @Optional()
    private readonly configService?: BomDocumentIntakeConfigService,
    @Optional()
    private readonly referenceLibraryService?: BomReferenceLibraryService,
    @Optional()
    private readonly pbomUnderstandingService?: PbomUnderstandingService,
    @Optional()
    private readonly pbomProfileReviewService?: PbomProfileReviewService
  ) {}

  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(_context: XpertResolvedViewHostContext, slot: string): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) {
      return []
    }

    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT

    return [
      {
        key: BOM_DOCUMENT_INTAKE_VIEW_KEY,
        title: text('BOM Review', 'BOM审核台'),
        description: text(
          'Review saved BOM work order changes parsed from engineering documents before creating the BOM.',
          '审核由工程文档解析后保存的 BOM 工单变更，并在确认后创建 BOM。'
        ),
        icon: BOM_REVIEW_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 20 : 10,
        refreshable: true,
        activation: {
          requiredFeatures: [BOM_REVIEW_WORKBENCH_CAPABILITY]
        },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('BOM Review', 'BOM审核台'),
                  order: 20,
                  icon: BOM_REVIEW_VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        parameters: [
          {
            key: 'workOrderId',
            label: text('Work Order', '工单'),
            type: 'string'
          },
          {
            key: 'workOrderNo',
            label: text('Work Order', '工作号'),
            type: 'string'
          }
        ],
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSort: true,
            supportsParameters: true,
            defaultPageSize: 50
          },
          cache: {
            enabled: false
          }
        },
        hostEvents: {
          subscriptions: [
            {
              key: bomArtifactSlug('document-intake-tool-completed'),
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [
                  ...BOM_CONTRACT_PROCESSING_TOOL_NAMES,
                  ...BOM_PBOM_LIBRARY_TOOL_NAMES
                ]
              },
              action: {
                type: 'forward',
                debounceMs: 1000
              }
            }
          ]
        },
        clientCommands: [
          {
            key: 'assistant.chat.send_message',
            label: text('Send to Assistant Chat', '发送到 Assistant 对话')
          },
          {
            key: WORKBENCH_FILE_OPEN_COMMAND,
            label: text('Open Workbench File Preview', '打开 Workbench 文件预览')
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
            key: 'approve_change',
            label: text('Approve', '确认'),
            icon: 'ri-check-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'edit_change',
            label: text('Edit', '修改'),
            icon: 'ri-edit-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: editChangeInputSchema
          },
          {
            key: 'reject_change',
            label: text('Reject', '拒绝'),
            icon: 'ri-close-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: rejectChangeInputSchema
          },
          {
            key: 'submit_review',
            label: text('Submit Review', '提交审核'),
            icon: 'ri-send-plane-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'commit_bom',
            label: text('Create BOM', '创建 BOM'),
            icon: 'ri-git-branch-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'accept_match',
            label: text('Accept Match', '采纳匹配'),
            icon: 'ri-check-double-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'reject_match',
            label: text('Reject Match', '驳回匹配'),
            icon: 'ri-close-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: rejectChangeInputSchema
          },
          {
            key: 'prepare_match_ai_review_chat_message',
            label: text('AI Review Match', 'AI复核匹配'),
            icon: 'ri-sparkling-2-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'mark_match_ai_review_dispatched',
            label: text('Mark AI Review Dispatched', '标记AI复核已发送'),
            icon: 'ri-check-line',
            actionType: 'invoke'
          },
          {
            key: 'mark_match_ai_review_failed',
            label: text('Mark AI Review Failed', '标记AI复核失败'),
            icon: 'ri-error-warning-line',
            actionType: 'invoke'
          },
          {
            key: 'match_contract_products',
            label: text('Run Contract Match', '执行合同匹配'),
            icon: 'ri-shuffle-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'index_imported_boms_to_knowledgebase',
            label: text('Index BOM Knowledgebase', '索引BOM知识库'),
            icon: 'ri-database-2-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'generate_contract_pbom',
            label: text('Generate PBOM', '生成PBOM'),
            icon: 'ri-node-tree',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: generateContractPbomInputSchema
          },
          {
            key: 'reparse_contract_document',
            label: text('Reparse Contract', '重新解析合同'),
            icon: 'ri-loop-right-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: contractReparseInputSchema
          },
          {
            key: 'delete_contract_document',
            label: text('Delete Contract', '删除合同'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'delete_contract_product_line',
            label: text('Remove Parsed Contract Line', '移除合同识别行'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'prepare_contract_reparse_chat_message',
            label: text('Prepare Reparse Chat Message', '准备重新解析对话消息'),
            icon: 'ri-chat-forward-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: contractReparseInputSchema
          },
          {
            key: 'mark_contract_reparse_dispatched',
            label: text('Mark Reparse Dispatched', '标记重新解析已发送'),
            icon: 'ri-check-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'mark_contract_reparse_failed',
            label: text('Mark Reparse Failed', '标记重新解析失败'),
            icon: 'ri-error-warning-line',
            actionType: 'invoke'
          },
          {
            key: 'review_contract_technical_difference',
            label: text('Review Technical Difference', '审核技术差异'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: reviewTechnicalDifferenceInputSchema
          },
          {
            key: 'confirm_material_master_merge',
            label: text('Confirm Material Merge', '确认物料归并'),
            icon: 'ri-git-merge-line',
            actionType: 'invoke',
            inputSchema: confirmMaterialMasterMergeInputSchema
          },
          {
            key: 'search_standard_material_masters',
            label: text('Search Standard Materials', '搜索标准物料'),
            icon: 'ri-search-line',
            actionType: 'invoke'
          },
          {
            key: RESOLVE_SOURCE_DOCUMENT_FILE_ACTION,
            label: text('Resolve Source Document File', '解析来源文档文件'),
            icon: 'ri-file-search-line',
            actionType: 'invoke'
          }
        ]
      },
      {
        key: BOM_TECHNICAL_NOTICE_VIEW_KEY,
        title: text('Technical Notice', '技术通知单'),
        description: text(
          'Review parsed technical notices, material replacement rows, and material master matching results.',
          '复核技术通知单解析结果、物料替换明细和物料主数据匹配结果。'
        ),
        icon: BOM_TECHNICAL_NOTICE_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 21 : 11,
        refreshable: true,
        activation: {
          requiredFeatures: [BOM_TECHNICAL_NOTICE_FEATURE]
        },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Technical Notice', '技术通知单'),
                  order: 21,
                  icon: BOM_TECHNICAL_NOTICE_VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSort: true,
            supportsParameters: true,
            defaultPageSize: 50
          },
          cache: {
            enabled: false
          }
        },
        hostEvents: {
          subscriptions: [
            {
              key: bomArtifactSlug('technical-notice-tool-completed'),
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [...BOM_TECHNICAL_NOTICE_TOOL_NAMES]
              },
              action: {
                type: 'forward',
                debounceMs: 1000
              }
            }
          ]
        },
        clientCommands: [
          {
            key: 'assistant.chat.send_message',
            label: text('Send to Assistant Chat', '发送到 Assistant 对话')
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
            key: 'prepare_technical_notice_original_bom_ai_chat_message',
            label: text('AI Find Original BOM', 'AI查找原BOM'),
            icon: 'ri-sparkling-2-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'match_technical_notice_materials',
            label: text('Match Materials', '匹配物料'),
            icon: 'ri-shuffle-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'get_technical_notice_material_match_detail',
            label: text('Get Material Match Detail', '获取物料匹配详情'),
            icon: 'ri-search-eye-line',
            actionType: 'invoke'
          },
          {
            key: 'review_technical_notice_line',
            label: text('Review Line', '审核明细'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: reviewTechnicalNoticeLineInputSchema
          },
          {
            key: 'confirm_material_master_merge',
            label: text('Confirm Material Merge', '确认物料归并'),
            icon: 'ri-git-merge-line',
            actionType: 'invoke',
            inputSchema: confirmMaterialMasterMergeInputSchema
          },
          {
            key: 'search_standard_material_masters',
            label: text('Search Standard Materials', '搜索标准物料'),
            icon: 'ri-search-line',
            actionType: 'invoke'
          }
        ]
      },
      {
        key: BOM_PBOM_LIBRARY_VIEW_KEY,
        title: text('Standard PBOM Library', '标准 PBOM 库'),
        description: text(
          'Import and maintain customer or ERP-synchronized standard production BOM trees used by quotation matching.',
          '导入并维护客户提供或 ERP 同步的标准生产 BOM 树，作为快速报价的匹配数据源。'
        ),
        icon: BOM_PRODUCT_PROFILE_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 21 : 11,
        refreshable: true,
        activation: { requiredFeatures: [BOM_PBOM_LIBRARY_FEATURE] },
        ...(fixed ? {
          workbench: {
            fixed: true,
            menu: {
              enabled: true,
              label: text('Standard PBOM Library', '标准 PBOM 库'),
              order: 21,
              icon: BOM_PRODUCT_PROFILE_VIEW_ICON
            }
          }
        } : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        fileAccess: DOWNLOAD_FILE_ACCESS,
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: { isolation: 'iframe', entry: BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY },
          dataSource: { mode: 'platform' }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSort: true,
            supportsParameters: true,
            defaultPageSize: 50
          },
          cache: { enabled: false }
        },
        hostEvents: {
          subscriptions: [{
            key: bomArtifactSlug('pbom-library-tool-completed'),
            event: 'assistant.tool.completed',
            filter: {
              sources: ['chatkit'],
              toolNames: [...BOM_PBOM_LIBRARY_TOOL_NAMES]
            },
            action: { type: 'forward', debounceMs: 1000 }
          }]
        },
        clientCommands: [
          {
            key: 'assistant.chat.send_message',
            label: text('Send to Assistant Chat', '发送到 Assistant 对话')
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
            key: 'preview_material_excel',
            label: text('Preview Standard PBOM Excel', '预览标准 PBOM Excel'),
            icon: 'ri-file-excel-2-line',
            actionType: 'invoke',
            transport: 'file'
          },
          {
            key: 'download_material_excel_template',
            label: text('Download Standard PBOM Import Template', '下载标准 PBOM 导入模板'),
            icon: 'ri-file-download-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'commit_material_excel',
            label: text('Import Standard PBOM Excel', '导入标准 PBOM Excel'),
            icon: 'ri-upload-cloud-2-line',
            actionType: 'invoke',
            transport: 'file'
          },
          {
            key: 'delete_material_tree',
            label: text('Delete Standard PBOM', '删除标准 PBOM'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'upsert_manual_product_profile',
            label: text('Maintain PBOM Product Profile', '维护 PBOM 产品画像'),
            icon: 'ri-edit-2-line',
            actionType: 'invoke'
          },
          {
            key: 'prepare_imported_bom_profile_ai_understanding_chat_message',
            label: text('AI Understand Standard PBOM', 'AI 理解标准 PBOM'),
            icon: 'ri-sparkling-2-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: prepareImportedBomUnderstandingInputSchema
          },
          {
            key: 'mark_imported_bom_profile_understanding_dispatched',
            label: text('Mark PBOM Understanding Dispatched', '标记 PBOM 理解已发送'),
            icon: 'ri-check-line',
            actionType: 'invoke'
          },
          {
            key: 'mark_imported_bom_profile_understanding_failed',
            label: text('Mark PBOM Understanding Failed', '标记 PBOM 理解失败'),
            icon: 'ri-error-warning-line',
            actionType: 'invoke'
          },
          {
            key: 'review_imported_bom_profile_attributes',
            label: text('Review PBOM Profile Attributes', '审核 PBOM 画像属性'),
            icon: 'ri-checkbox-circle-line',
            actionType: 'invoke',
            inputSchema: reviewImportedBomProfileAttributesInputSchema
          },
          {
            key: 'activate_imported_bom_profile',
            label: text('Confirm and Activate PBOM Profile', '确认并启用 PBOM 画像'),
            icon: 'ri-shield-check-line',
            actionType: 'invoke',
            inputSchema: activateImportedBomProfileInputSchema
          },
          {
            key: 'index_imported_boms_to_knowledgebase',
            label: text('Index Standard PBOM Knowledgebase', '索引标准 PBOM 知识库'),
            icon: 'ri-database-2-line',
            placement: 'toolbar',
            actionType: 'invoke'
          }
        ]
      },
      {
        key: BOM_PRODUCT_PROFILE_VIEW_KEY,
        title: text('Data Maintenance', '数据维护'),
        description: text(
          'Maintain reusable production profiles and governed material master data.',
          '维护可复用成品画像和受控物料主数据。'
        ),
        icon: BOM_PRODUCT_PROFILE_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 22 : 12,
        refreshable: true,
        activation: {
          requiredFeatures: [BOM_PRODUCT_PROFILE_ADMIN_FEATURE]
        },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Data Maintenance', '数据维护'),
                  order: 22,
                  icon: BOM_PRODUCT_PROFILE_VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSort: true,
            supportsParameters: true,
            defaultPageSize: 50
          },
          cache: {
            enabled: false
          }
        },
        hostEvents: {
          subscriptions: [
            {
              key: bomArtifactSlug('product-profile-tool-completed'),
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [
                  ...BOM_PRODUCT_PROFILE_ADMIN_TOOL_NAMES,
                  ...BOM_MATERIAL_MASTER_ADMIN_TOOL_NAMES
                ]
              },
              action: {
                type: 'forward',
                debounceMs: 1000
              }
            }
          ]
        },
        clientCommands: [
          {
            key: 'assistant.chat.send_message',
            label: text('Send to Assistant Chat', '发送到 Assistant 对话')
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
            key: 'upsert_manual_product_profile',
            label: text('Add Manual Product Profile', '新增人工成品画像'),
            icon: 'ri-add-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: manualProductProfileInputSchema
          },
          {
            key: 'upsert_material_master',
            label: text('Save Material Master', '保存物料主数据'),
            icon: 'ri-save-3-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: materialMasterInputSchema
          },
          {
            key: 'confirm_material_master_merge',
            label: text('Confirm Material Merge', '确认物料归并'),
            icon: 'ri-git-merge-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: confirmMaterialMasterMergeInputSchema
          },
          {
            key: 'unmerge_material_master',
            label: text('Unmerge Material', '取消物料归并'),
            icon: 'ri-git-close-pull-request-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: unmergeMaterialMasterInputSchema
          },
          {
            key: 'get_material_master_merge_group',
            label: text('Material Merge Group', '物料归并组'),
            icon: 'ri-node-tree',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'search_standard_material_masters',
            label: text('Search Standard Materials', '搜索标准物料'),
            icon: 'ri-search-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'prepare_material_master_similarity_ai_chat_message',
            label: text('AI Find Similar Materials', 'AI找相似物料'),
            icon: 'ri-sparkling-2-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: materialMasterSimilarityInputSchema
          },
          {
            key: 'mark_material_master_similarity_dispatched',
            label: text('Mark Similarity AI Dispatched', '标记相似物料AI已发送'),
            icon: 'ri-send-plane-line',
            actionType: 'invoke',
            inputSchema: materialMasterSimilarityInputSchema
          },
          {
            key: 'mark_material_master_similarity_failed',
            label: text('Mark Similarity AI Failed', '标记相似物料AI失败'),
            icon: 'ri-error-warning-line',
            actionType: 'invoke',
            inputSchema: materialMasterSimilarityInputSchema
          },
          {
            key: 'get_material_master_similarity_review',
            label: text('Get Similarity AI Review', '获取相似物料AI推荐'),
            icon: 'ri-file-search-line',
            actionType: 'invoke',
            inputSchema: materialMasterSimilarityInputSchema
          },
          {
            key: 'reindex_material_masters_to_knowledgebase',
            label: text('Reindex Material Master KB', '重建物料知识库索引'),
            icon: 'ri-database-2-line',
            placement: 'toolbar',
            actionType: 'invoke'
          },
          {
            key: 'delete_manual_product_profile',
            label: text('Delete Manual Product Profile', '删除人工成品画像'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke'
          }
        ]
      },
      {
        key: BOM_REFERENCE_LIBRARY_VIEW_KEY,
        title: text('Technical Agreement Library', '技术协议资料库'),
        description: text(
          'Manage reusable technical agreement packages, source documents, structured requirements, evidence, and knowledgebase indexing.',
          '管理可复用技术协议资料包、文件清单、结构化要求、证据和知识库索引。'
        ),
        icon: BOM_REFERENCE_LIBRARY_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 25 : 15,
        refreshable: true,
        activation: {
          requiredFeatures: [BOM_REFERENCE_LIBRARY_ADMIN_FEATURE]
        },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Technical Agreement Library', '技术协议资料库'),
                  order: 25,
                  icon: BOM_REFERENCE_LIBRARY_VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: BOM_REFERENCE_LIBRARY_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: true,
            supportsSearch: true,
            supportsSort: true,
            supportsParameters: true,
            defaultPageSize: 50
          },
          cache: {
            enabled: false
          }
        },
        hostEvents: {
          subscriptions: [
            {
              key: bomArtifactSlug('reference-library-tool-completed'),
              event: 'assistant.tool.completed',
              filter: {
                sources: ['chatkit'],
                toolNames: [...BOM_REFERENCE_LIBRARY_TOOL_NAMES]
              },
              action: {
                type: 'forward',
                debounceMs: 1000
              }
            }
          ]
        },
        clientCommands: [
          {
            key: WORKBENCH_FILE_OPEN_COMMAND,
            label: text('Open Workbench File Preview', '打开 Workbench 文件预览')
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
            key: 'upload_reference_package',
            label: text('Upload Reference Package', '上传资料包'),
            icon: 'ri-upload-cloud-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            transport: 'file',
            inputSchema: uploadReferencePackageInputSchema
          },
          {
            key: RESOLVE_SOURCE_DOCUMENT_FILE_ACTION,
            label: text('Preview Source Document', '预览来源文件'),
            icon: 'ri-file-search-line',
            placement: 'row',
            actionType: 'invoke'
          },
          {
            key: 'review_reference_requirement',
            label: text('Review Requirement', '审核资料要求'),
            icon: 'ri-checkbox-circle-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: reviewReferenceRequirementInputSchema
          },
          {
            key: 'delete_reference_requirement',
            label: text('Delete Requirement', '删除资料要求'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: deleteReferenceRequirementInputSchema
          },
          {
            key: 'finalize_reference_package',
            label: text('Activate Reference Package', '启用资料包'),
            icon: 'ri-archive-stack-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: finalizeReferencePackageInputSchema
          },
          {
            key: 'reindex_reference_package_to_knowledgebase',
            label: text('Index Reference Package', '索引资料包'),
            icon: 'ri-database-2-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: reindexReferencePackageInputSchema
          },
          {
            key: 'update_reference_package_knowledgebase',
            label: text('Configure Package Knowledgebase', '配置资料包知识库'),
            icon: 'ri-database-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: updateReferencePackageKnowledgebaseInputSchema
          },
          {
            key: 'bind_reference_package_profile',
            label: text('Bind Product Profile', '绑定BOM画像'),
            icon: 'ri-links-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: bindReferencePackageProfileInputSchema
          },
          {
            key: 'reprocess_reference_source_document',
            label: text('Reprocess Source Document', '重新解析来源文件'),
            icon: 'ri-loop-right-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: reprocessReferenceSourceDocumentInputSchema
          },
          {
            key: 'delete_reference_source_document',
            label: text('Delete Source Document', '删除来源文件'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: deleteReferenceSourceDocumentInputSchema
          },
          {
            key: 'delete_reference_package',
            label: text('Delete Reference Package', '删除资料包'),
            icon: 'ri-delete-bin-line',
            placement: 'row',
            actionType: 'invoke',
            inputSchema: deleteReferencePackageInputSchema
          }
        ]
      },
      {
        key: BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
        title: text('BOM Algorithm Config', 'BOM 算法配置'),
        description: text(
          'Edit BOM matching weights and scoring parameters as YAML.',
          '用 YAML 配置 BOM 匹配权重与评分参数。'
        ),
        icon: BOM_CONFIG_VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 30 : 20,
        refreshable: true,
        activation: {
          requiredFeatures: [BOM_ALGORITHM_CONFIG_ADMIN_FEATURE]
        },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('Algorithm Config', '算法配置'),
                  order: 30,
                  icon: BOM_CONFIG_VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        view: {
          type: 'remote_component',
          runtime: 'react',
          protocolVersion: 1,
          component: {
            isolation: 'iframe',
            entry: BOM_DOCUMENT_INTAKE_CONFIG_REMOTE_ENTRY_KEY
          },
          dataSource: {
            mode: 'platform'
          }
        },
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsParameters: true
          },
          cache: {
            enabled: false
          }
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
            key: 'save_algorithm_config',
            label: text('Save Config', '保存配置'),
            icon: 'ri-save-3-line',
            placement: 'toolbar',
            actionType: 'invoke',
            inputSchema: saveConfigInputSchema
          },
          {
            key: 'reset_algorithm_config',
            label: text('Reset Config', '恢复默认'),
            icon: 'ri-restart-line',
            placement: 'toolbar',
            actionType: 'invoke'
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
    const bomReviewView = isBomReviewViewKey(viewKey)
    const bomProductProfileView = isBomProductProfileViewKey(viewKey)
    const bomPbomLibraryView = isBomPbomLibraryViewKey(viewKey)
    const bomTechnicalNoticeView = isBomTechnicalNoticeViewKey(viewKey)
    const reviewEntry =
      (bomReviewView || bomProductProfileView) && component.entry === BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY
    const technicalNoticeEntry =
      bomTechnicalNoticeView && component.entry === BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY
    const configEntry =
      viewKey === BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY && component.entry === BOM_DOCUMENT_INTAKE_CONFIG_REMOTE_ENTRY_KEY
    const referenceEntry =
      viewKey === BOM_REFERENCE_LIBRARY_VIEW_KEY && component.entry === BOM_REFERENCE_LIBRARY_REMOTE_ENTRY_KEY
    const pbomLibraryEntry = bomPbomLibraryView && component.entry === BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY
    if (!reviewEntry && !technicalNoticeEntry && !configEntry && !referenceEntry && !pbomLibraryEntry) {
      return {
        html: '<!doctype html><html><body>Unsupported remote component entry.</body></html>',
        contentType: 'text/html; charset=utf-8'
      }
    }

    const entryKey = pbomLibraryEntry
      ? BOM_PBOM_LIBRARY_REMOTE_ENTRY_KEY
      : reviewEntry
      ? BOM_DOCUMENT_INTAKE_REMOTE_ENTRY_KEY
      : technicalNoticeEntry
        ? BOM_TECHNICAL_NOTICE_REMOTE_ENTRY_KEY
        : referenceEntry
          ? BOM_REFERENCE_LIBRARY_REMOTE_ENTRY_KEY
          : BOM_DOCUMENT_INTAKE_CONFIG_REMOTE_ENTRY_KEY
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(join(__dirname, 'remote-components', entryKey, 'app.js'), 'utf8'),
      pbomLibraryEntry
        ? readFile(join(__dirname, 'remote-components', entryKey, 'app.css'), 'utf8')
        : Promise.resolve(undefined),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])

    return {
      html: renderRemoteReactIframeHtml({
        title:
          pbomLibraryEntry
            ? 'Standard PBOM Library'
            : reviewEntry && bomProductProfileView
            ? 'Data Maintenance'
            : technicalNoticeEntry
              ? 'Technical Notice'
              : reviewEntry
                ? 'BOM Review'
                : referenceEntry
                  ? 'Technical Agreement Library'
                  : 'BOM Algorithm Config',
        lang: 'zh-Hans',
        reactUmd: react,
        reactDomUmd: reactDom,
        appScript,
        appCss
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async resolveViewFile(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    request: XpertViewFileAccessRequest
  ): Promise<XpertViewFileResource> {
    if (viewKey !== BOM_PBOM_LIBRARY_VIEW_KEY || request.purpose !== 'download') {
      throw new Error('Standard PBOM file access request is invalid')
    }
    const filePath = requireWorkspacePathPrefix(request.fileKey, PBOM_TEMPLATE_FOLDER)
    const fileName = filePath.slice(filePath.lastIndexOf('/') + 1)
    const reference: WorkspacePortableFileReference = {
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
      mimeType: XLSX_MIME_TYPE
    }
    const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
    if (!workspaceFiles) throw new Error('Workspace files runtime capability is not available')
    const resolved = await workspaceFiles.resolveFile(reference)
    return {
      reference: {
        ...reference,
        size: resolved.size ?? null
      },
      fileName,
      mimeType: XLSX_MIME_TYPE,
      ...(typeof resolved.size === 'number' ? { size: resolved.size } : {})
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery
  ): Promise<XpertViewDataResult> {
    if (viewKey === BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY) {
      const scope = scopeFromContext(context)
      return {
        items: [],
        total: 0,
        summary: {
          mode: 'algorithmConfig'
        },
        meta: await this.requireConfigService().getMatchingConfigView(scope)
      }
    }
    if (viewKey === BOM_REFERENCE_LIBRARY_VIEW_KEY) {
      const scope = scopeFromContext(context)
      const viewMode = getStringParameter(query.parameters, 'viewMode') ?? 'referencePackages'
      const data = await this.requireReferenceLibraryService().getReferenceViewData(
        scope,
        {
          viewMode,
          page: query.page,
          pageSize: query.pageSize,
          search: query.search,
          packageId: getStringParameter(query.parameters, 'packageId'),
          packageCode: getStringParameter(query.parameters, 'packageCode')
        },
        {
          knowledgebaseDocuments: this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
        }
      )
      const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
      const productProfileOptions = await this.pbomGenerationService.findProductProfileOptions(scope)
      return {
        ...data,
        meta: {
          ...(data as { meta?: Record<string, unknown> }).meta,
          knowledgebaseOptions,
          productProfileOptions
        }
      }
    }
    if (isBomTechnicalNoticeViewKey(viewKey)) {
      const data = await this.technicalNoticeService.getTechnicalNoticeViewData(scopeFromContext(context), {
        noticeId: getStringParameter(query.parameters, 'noticeId'),
        noticeNo: getStringParameter(query.parameters, 'noticeNo'),
        workOrderNo: getStringParameter(query.parameters, 'workOrderNo'),
        search: query.search,
        page: query.page,
        pageSize: query.pageSize
      })
      const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
      return {
        ...data,
        meta: {
          ...(data as { meta?: Record<string, unknown> }).meta,
          knowledgebaseOptions
        }
      }
    }
    if (isBomPbomLibraryViewKey(viewKey)) {
      return this.getBomProductProfileViewData(context, query, 'pbomLibrary')
    }
    if (isBomProductProfileViewKey(viewKey)) {
      const requestedViewMode = getStringParameter(query.parameters, 'viewMode')
      const viewMode = requestedViewMode === 'materialMaster' ? 'materialMaster' : 'productProfiles'
      return this.getBomProductProfileViewData(context, query, viewMode)
    }
    if (!isBomReviewViewKey(viewKey)) {
      return {}
    }
    if (getStringParameter(query.parameters, 'viewMode') === 'process') {
      return this.pbomGenerationService.getProcessViewData(scopeFromContext(context), {
        contractId: getStringParameter(query.parameters, 'contractId'),
        contractNo: getStringParameter(query.parameters, 'contractNo'),
        runId: getStringParameter(query.parameters, 'runId')
      })
    }
    if (getStringParameter(query.parameters, 'viewMode') === 'matches') {
      const scope = scopeFromContext(context)
      const contractOptions = await this.contractDocumentService.findRecentContracts(scope, 50)
      const runId = getStringParameter(query.parameters, 'runId')
      const requestedContractNo = getStringParameter(query.parameters, 'contractNo')
      const contractNo = requestedContractNo || (runId ? undefined : contractOptions[0]?.contractNo)
      const [matchData, knowledgebaseOptions] = await Promise.all([
        this.matcherService.getMatchViewData(scope, {
          runId,
          contractNo
        }),
        this.getWorkspaceKnowledgebaseOptions(context)
      ])
      return {
        ...matchData,
        meta: {
          contractOptions,
          knowledgebaseOptions
        }
      }
    }
    if (getStringParameter(query.parameters, 'viewMode') === 'candidateBomDetail') {
      const scope = scopeFromContext(context)
      const matchId = getStringParameter(query.parameters, 'matchId')
      const candidateRank = getNumberParameter(query.parameters, 'candidateRank')
      const candidateKey = getStringParameter(query.parameters, 'candidateKey')
      return {
        items: [],
        total: 0,
        summary: {
          mode: 'candidateBomDetail'
        },
        meta: await this.matcherService.getCandidateBomDetail(scope, {
          matchId,
          candidateRank,
          candidateKey
        })
      }
    }
    if (getStringParameter(query.parameters, 'viewMode') === 'contracts') {
      const scope = scopeFromContext(context)
      const [contracts, referencePackageOptions] = await Promise.all([
        this.contractDocumentService.findContracts(
          scope,
          {
            page: query.page,
            pageSize: query.pageSize,
            search: query.search,
            sortBy: query.sortBy,
            sortDirection: query.sortDirection
          },
          {
            assistantTask: this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability),
            xpertId: context.hostId
          }
        ),
        this.referenceLibraryService?.findReferencePackageOptions
          ? this.referenceLibraryService.findReferencePackageOptions(scope, {
              activeOnly: true,
              limit: 100
            })
          : []
      ])
      return {
        items: contracts.items,
        total: contracts.total,
        summary: {
          mode: 'contracts',
          page: contracts.page,
          pageSize: contracts.pageSize,
          search: contracts.search
        },
        meta: {
          referencePackageOptions
        }
      }
    }
    const workOrderId = getStringParameter(query.parameters, 'workOrderId')
    const workOrderNo = getStringParameter(query.parameters, 'workOrderNo')
    return this.service.getViewData(scopeFromContext(context), { workOrderId, workOrderNo })
  }

  private async getBomProductProfileViewData(
    context: XpertResolvedViewHostContext,
    query: XpertViewQuery,
    viewMode: string
  ): Promise<XpertViewDataResult> {
    const scope = scopeFromContext(context)
    if (viewMode === 'materialMaster') {
      const data = await this.technicalNoticeService.getMaterialMasterViewData(scope, {
        search: query.search,
        status: normalizeMaterialMasterStatus(getStringParameter(query.parameters, 'status')),
        standardOnly: getBooleanParameter(query.parameters, 'standardOnly'),
        page: query.page,
        pageSize: query.pageSize
      })
      const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
      return {
        ...data,
        meta: {
          ...(data as { meta?: Record<string, unknown> }).meta,
          knowledgebaseOptions
        }
      }
    }
    if (viewMode === 'pbomLibrary') {
      const [recentImports, knowledgebaseOptions, superBomTargets] = await Promise.all([
        this.materialItemService.findRecentImportRoots(scope, 50),
        this.getWorkspaceKnowledgebaseOptions(context),
        this.pbomUnderstandingService?.listPublishedTargets(scope) ?? Promise.resolve([])
      ])
      const rootId = getStringParameter(query.parameters, 'rootId') ?? recentImports[0]?.id
      const tree = rootId ? await this.materialItemService.findTree(scope, { rootId }) : []
      return {
        items: tree,
        total: recentImports.length,
        summary: {
          mode: viewMode
        },
        meta: {
          viewMode,
          selectedRootId: rootId,
          recentImports: recentImports.map(serializeMaterialRoot),
          knowledgebaseOptions,
          superBomTargets
        }
      }
    }
    const [recentImports, manualProfiles] = await Promise.all([
      this.materialItemService.findRecentImportRoots(scope, 50),
      this.materialItemService.getProductProfileContext(scope, {
        statuses: ['pending', 'confirmed', 'active', 'archived', 'failed'],
        limit: 20
      })
    ])
    return {
      items: [],
      total: recentImports.length,
      summary: {
        mode: 'productProfiles'
      },
      meta: {
        viewMode: 'productProfiles',
        recentImports: recentImports.map(serializeMaterialRoot),
        manualProductProfiles: manualProfiles.profiles
      }
    }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey === BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY) {
      try {
        const scope = scopeFromContext(context)
        if (actionKey === 'refresh') {
          return success('BOM algorithm config refreshed', 'BOM 算法配置已刷新')
        }
        if (actionKey === 'save_algorithm_config') {
          const result = await this.requireConfigService().saveMatchingConfigYaml(scope, requireYamlInput(request))
          return {
            ...success('BOM algorithm config saved', 'BOM 算法配置已保存'),
            data: result
          }
        }
        if (actionKey === 'reset_algorithm_config') {
          const result = await this.requireConfigService().resetMatchingConfig(scope)
          return {
            ...success('BOM algorithm config reset', 'BOM 算法配置已恢复默认'),
            data: result
          }
        }
        return failure('Unsupported action', '不支持的操作')
      } catch (error) {
        const message = getActionErrorMessage(error, 'Action failed')
        return {
          success: false,
          message: text(message, message)
        }
      }
    }

    if (viewKey === BOM_REFERENCE_LIBRARY_VIEW_KEY) {
      try {
        const scope = scopeFromContext(context)
        if (actionKey === 'refresh') {
          return success('Technical agreement library refreshed', '技术协议资料库已刷新')
        }

        if (actionKey === RESOLVE_SOURCE_DOCUMENT_FILE_ACTION) {
          const file = await this.resolveReferenceSourceDocumentFile(request)
          return {
            ...success('Reference source document file is ready', '资料文件已就绪'),
            data: file,
            refresh: false
          }
        }

        if (actionKey === 'review_reference_requirement') {
          const status = getStringInput(request.input, 'status')
          const result = await this.requireReferenceLibraryService().reviewRequirement(scope, {
            requirementId: getStringInput(request.input, 'requirementId') ?? requireTargetId(request),
            status:
              status === 'pending' || status === 'confirmed' || status === 'active' || status === 'discarded'
                ? status
                : 'pending',
            reviewComment: getStringInput(request.input, 'reviewComment')
          })
          return {
            ...success('Reference requirement reviewed', '资料库要求已审核'),
            data: result
          }
        }

        if (actionKey === 'finalize_reference_package') {
          const result = await this.requireReferenceLibraryService().finalizeReferencePackage(
            {
              packageId:
                getStringInput(request.input, 'packageId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'packageId'),
              packageCode:
                getStringInput(request.input, 'packageCode') ?? getStringParameter(request.parameters, 'packageCode'),
              packageVersion:
                getStringInput(request.input, 'packageVersion') ??
                getStringParameter(request.parameters, 'packageVersion'),
              status: normalizeReferencePackageStatus(getStringInput(request.input, 'status')),
              active: getBooleanInput(request.input, 'active'),
              reviewComment: getStringInput(request.input, 'reviewComment')
            },
            scope
          )
          return {
            ...success('Reference package finalized', '资料包已完成审核'),
            data: result
          }
        }

        if (actionKey === 'delete_reference_package') {
          const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
          const result = await this.requireReferenceLibraryService().deleteReferencePackage(
            {
              packageId:
                getStringInput(request.input, 'packageId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'packageId'),
              packageCode:
                getStringInput(request.input, 'packageCode') ?? getStringParameter(request.parameters, 'packageCode'),
              packageVersion:
                getStringInput(request.input, 'packageVersion') ??
                getStringParameter(request.parameters, 'packageVersion')
            },
            scope,
            {
              knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
              knowledgebaseDocuments: this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability),
              xpertId: context.hostId,
              agentKey: getAgentKey(context),
              knowledgebaseIds: knowledgebaseOptions.map((item) => item.id).filter((id): id is string => Boolean(id))
            }
          )
          return {
            ...success('Reference package deleted', '资料包已删除'),
            data: result
          }
        }

        if (actionKey === 'delete_reference_source_document') {
          const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
          const result = await this.requireReferenceLibraryService().deleteReferenceSourceDocument(
            {
              sourceDocumentId:
                getStringInput(request.input, 'sourceDocumentId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'sourceDocumentId')
            },
            scope,
            {
              knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
              knowledgebaseDocuments: this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability),
              xpertId: context.hostId,
              agentKey: getAgentKey(context),
              knowledgebaseIds: knowledgebaseOptions.map((item) => item.id).filter((id): id is string => Boolean(id))
            }
          )
          return {
            ...success('Reference source document deleted', '资料文件已删除'),
            data: result
          }
        }

        if (actionKey === 'reprocess_reference_source_document') {
          const result = await this.requireReferenceLibraryService().reprocessReferenceSourceDocument(
            {
              sourceDocumentId:
                getStringInput(request.input, 'sourceDocumentId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'sourceDocumentId')
            },
            scope,
            {
              knowledgebaseDocuments: this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
            }
          )
          return {
            ...success('Reference source document reprocessing started', '资料文件已重新提交解析'),
            data: result
          }
        }

        if (actionKey === 'delete_reference_requirement') {
          const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
          const result = await this.requireReferenceLibraryService().deleteReferenceRequirement(
            {
              requirementId:
                getStringInput(request.input, 'requirementId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'requirementId')
            },
            scope,
            {
              knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
              xpertId: context.hostId,
              agentKey: getAgentKey(context),
              knowledgebaseIds: knowledgebaseOptions.map((item) => item.id).filter((id): id is string => Boolean(id))
            }
          )
          return {
            ...success('Reference requirement deleted', '资料要求已删除'),
            data: result
          }
        }

        if (actionKey === 'update_reference_package_knowledgebase') {
          const knowledgebaseId = getStringInput(request.input, 'knowledgebaseId')
          const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
          if (!knowledgebaseId) {
            throw new Error('knowledgebaseId is required')
          }
          if (knowledgebaseOptions.length && !knowledgebaseOptions.some((item) => item.id === knowledgebaseId)) {
            throw new Error('Selected knowledgebase is not available in this workspace')
          }
          const result = await this.requireReferenceLibraryService().updateReferencePackageKnowledgebase(
            {
              packageId:
                getStringInput(request.input, 'packageId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'packageId'),
              packageCode:
                getStringInput(request.input, 'packageCode') ?? getStringParameter(request.parameters, 'packageCode'),
              packageVersion:
                getStringInput(request.input, 'packageVersion') ??
                getStringParameter(request.parameters, 'packageVersion'),
              knowledgebaseId
            },
            scope
          )
          return {
            ...success('Reference package knowledgebase was updated', '资料包知识库配置已更新'),
            data: result
          }
        }

        if (actionKey === 'bind_reference_package_profile') {
          const result = await this.pbomGenerationService.bindReferencePackageProductProfile(scope, {
            packageId:
              getStringInput(request.input, 'packageId') ??
              optionalString(request.targetId) ??
              getStringParameter(request.parameters, 'packageId'),
            productProfileId: getStringInput(request.input, 'productProfileId'),
            profileKey: getStringInput(request.input, 'profileKey'),
            rootId: getStringInput(request.input, 'rootId')
          })
          return {
            ...success('Product profile bound to reference package', 'BOM画像已绑定到资料包'),
            data: result
          }
        }

        if (actionKey === 'reindex_reference_package_to_knowledgebase') {
          const knowledgebaseId = getStringInput(request.input, 'knowledgebaseId')
          const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
          const result = await this.requireReferenceLibraryService().reindexReferencePackageToKnowledgebase(
            {
              packageId:
                getStringInput(request.input, 'packageId') ??
                optionalString(request.targetId) ??
                getStringParameter(request.parameters, 'packageId'),
              packageCode:
                getStringInput(request.input, 'packageCode') ?? getStringParameter(request.parameters, 'packageCode'),
              packageVersion:
                getStringInput(request.input, 'packageVersion') ??
                getStringParameter(request.parameters, 'packageVersion'),
              knowledgebaseId
            },
            scope,
            {
              knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
              xpertId: context.hostId,
              agentKey: getAgentKey(context),
              knowledgebaseIds: knowledgebaseOptions.map((item) => item.id).filter((id): id is string => Boolean(id)),
              executionId: getStringInput(request.input, 'executionId'),
              threadId: getStringInput(request.input, 'threadId')
            }
          )
          return {
            ...success('Reference package was indexed', '资料包要求已索引到知识库'),
            data: result
          }
        }

        return failure('Unsupported action', '不支持的操作')
      } catch (error) {
        const message = getActionErrorMessage(error, 'Action failed')
        return {
          success: false,
          message: text(message, message)
        }
      }
    }

    if (isBomTechnicalNoticeViewKey(viewKey)) {
      if (!BOM_TECHNICAL_NOTICE_VIEW_ACTION_KEYS.has(actionKey)) {
        return failure('Unsupported technical notice action', '不支持的技术通知单操作')
      }
      try {
        const scope = scopeFromContext(context)
        if (actionKey === 'refresh') {
          return success('Technical notice view refreshed', '技术通知单视图已刷新')
        }
        if (actionKey === 'prepare_technical_notice_original_bom_ai_chat_message') {
          const result = await this.technicalNoticeService.prepareOriginalBomAiBindingChatMessage(scope, {
            noticeId:
              getStringInput(request.input, 'noticeId') ??
              optionalString(request.targetId) ??
              getStringParameter(request.parameters, 'noticeId')
          })
          return {
            ...success('Original BOM AI binding message is ready', '原BOM AI查找消息已准备'),
            data: result,
            refresh: false
          }
        }
        if (actionKey === 'match_technical_notice_materials') {
          const result = await this.technicalNoticeService.matchTechnicalNoticeMaterials(scope, {
            noticeId:
              getStringInput(request.input, 'noticeId') ??
              optionalString(request.targetId) ??
              getStringParameter(request.parameters, 'noticeId'),
            noticeNo: getStringInput(request.input, 'noticeNo') ?? getStringParameter(request.parameters, 'noticeNo'),
            workOrderNo:
              getStringInput(request.input, 'workOrderNo') ?? getStringParameter(request.parameters, 'workOrderNo'),
            lineIds: getStringArrayInput(request.input, 'lineIds'),
            topK: getNumberInput(request.input, 'topK'),
            retrievalProvider: normalizeTechnicalNoticeRetrievalProvider(getStringInput(request.input, 'retrievalProvider')),
            knowledgebaseIds: getStringArrayInput(request.input, 'knowledgebaseIds'),
            retrievalMode: normalizeKnowledgebaseRetrievalMode(getStringInput(request.input, 'retrievalMode')),
            scoreThreshold: getNumberInput(request.input, 'scoreThreshold')
          }, {
            knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
          })
          return {
            ...success('Technical notice materials matched', '技术通知单物料匹配已完成'),
            data: result
          }
        }
        if (actionKey === 'get_technical_notice_material_match_detail') {
          const result = await this.technicalNoticeService.getTechnicalNoticeMaterialMatchDetail(scope, {
            lineId: getStringInput(request.input, 'lineId') ?? requireTargetId(request)
          })
          return {
            ...success('Technical notice material match detail loaded', '技术通知单物料匹配详情已加载'),
            data: result,
            refresh: false
          }
        }
        if (actionKey === 'review_technical_notice_line') {
          const status = normalizeTechnicalNoticeLineReviewStatus(getStringInput(request.input, 'reviewStatus'))
          const result = await this.technicalNoticeService.saveTechnicalNoticeLineReview(scope, {
            lineId: getStringInput(request.input, 'lineId') ?? requireTargetId(request),
            reviewStatus: status,
            reviewComment: getStringInput(request.input, 'reviewComment'),
            finalOriginalMaterialNo: getStringInput(request.input, 'finalOriginalMaterialNo'),
            finalOriginalMaterialName: getStringInput(request.input, 'finalOriginalMaterialName'),
            finalTargetMaterialNo: getStringInput(request.input, 'finalTargetMaterialNo'),
            finalTargetMaterialName: getStringInput(request.input, 'finalTargetMaterialName'),
            finalQuantity: getStringInput(request.input, 'finalQuantity'),
            finalUnit: getStringInput(request.input, 'finalUnit'),
            matchedMaterialMasterId: getStringInput(request.input, 'matchedMaterialMasterId')
          })
          return {
            ...success('Technical notice line reviewed', '技术通知单明细已审核'),
            data: result
          }
        }
        if (actionKey === 'confirm_material_master_merge') {
          const result = await this.technicalNoticeService.confirmMaterialMasterMerge(scope, {
            standardMaterialMasterId:
              getStringInput(request.input, 'standardMaterialMasterId') ?? optionalString(request.targetId),
            standardMaterialNo: getStringInput(request.input, 'standardMaterialNo'),
            mergeMaterialMasterIds: getStringArrayInput(request.input, 'mergeMaterialMasterIds'),
            mergeMaterialNos: getStringArrayInput(request.input, 'mergeMaterialNos'),
            profilePatch: getMaterialProfilePatchInput(request.input),
            source: getMaterialMergeSourceInput(request.input),
            reviewComment: getStringInput(request.input, 'reviewComment')
          })
          return {
            ...success('Material master merge was confirmed', '物料归并已确认'),
            data: result
          }
        }
        if (actionKey === 'search_standard_material_masters') {
          const result = await this.technicalNoticeService.searchStandardMaterialMasters(scope, {
            query: getStringInput(request.input, 'query'),
            materialNo: getStringInput(request.input, 'materialNo'),
            materialName: getStringInput(request.input, 'materialName'),
            status: normalizeMaterialMasterStatus(getStringInput(request.input, 'status')),
            standardOnly: true,
            limit: getNumberInput(request.input, 'limit')
          })
          return {
            ...success('Standard material masters loaded', '标准物料已加载'),
            data: {
              items: result,
              total: result.length
            },
            refresh: false
          }
        }
        return failure('Unsupported action', '不支持的操作')
      } catch (error) {
        const message = getActionErrorMessage(error, 'Action failed')
        return {
          success: false,
          message: text(message, message)
        }
      }
    }

    if (!isBomReviewViewKey(viewKey) && !isBomProductProfileViewKey(viewKey) && !isBomPbomLibraryViewKey(viewKey)) {
      return failure('Unsupported view', '不支持的视图')
    }
    if (isBomProductProfileViewKey(viewKey) && !BOM_PRODUCT_PROFILE_VIEW_ACTION_KEYS.has(actionKey)) {
      return failure('Unsupported data maintenance action', '不支持的数据维护操作')
    }
    if (isBomPbomLibraryViewKey(viewKey) && !BOM_PBOM_LIBRARY_VIEW_ACTION_KEYS.has(actionKey)) {
      return failure('Unsupported Standard PBOM library action', '不支持的标准 PBOM 库操作')
    }
    if (
      isBomReviewViewKey(viewKey) &&
      actionKey !== 'refresh' &&
      ((BOM_PRODUCT_PROFILE_VIEW_ACTION_KEYS.has(actionKey) &&
        !BOM_MATERIAL_MASTER_GOVERNANCE_VIEW_ACTION_KEYS.has(actionKey)) ||
        BOM_PBOM_LIBRARY_VIEW_ACTION_KEYS.has(actionKey))
    ) {
      return failure('Unsupported BOM review action', '不支持的BOM审核台操作')
    }

    try {
      const scope = scopeFromContext(context)
      if (actionKey === 'refresh') {
        return success('BOM view refreshed', 'BOM 视图已刷新')
      }

      if (actionKey === 'download_material_excel_template') {
        const workspaceFiles = this.runtimeCapabilities?.get(WorkspaceFilesRuntimeCapability)
        if (!workspaceFiles) {
          throw new Error('Workspace files runtime capability is not available')
        }
        const created = this.materialExcelImportService.createTemplate(context.locale)
        const uploaded = await workspaceFiles.uploadBuffer({
          tenantId: context.tenantId,
          userId: context.userId,
          catalog: 'xperts',
          xpertId: context.hostId,
          isolateByUser: false,
          buffer: created.buffer,
          originalName: created.fileName,
          mimeType: XLSX_MIME_TYPE,
          size: created.buffer.length,
          folder: PBOM_TEMPLATE_FOLDER
        })
        return {
          ...success('Standard PBOM import template is ready', '标准 PBOM 导入模板已生成'),
          data: {
            file: {
              id: uploaded.filePath,
              fileKey: uploaded.filePath,
              name: created.fileName,
              mimeType: uploaded.mimeType ?? XLSX_MIME_TYPE,
              size: uploaded.size ?? created.buffer.length
            }
          },
          refresh: false
        }
      }

      if (actionKey === RESOLVE_SOURCE_DOCUMENT_FILE_ACTION) {
        const file = await this.resolveSourceDocumentFile(scope, request)
        return {
          ...success('Source document file is ready', '来源文档文件已就绪'),
          data: file,
          refresh: false
        }
      }

      if (actionKey === 'approve_change') {
        await this.service.approveChange(scope, requireTargetId(request))
        return success('BOM change approved', 'BOM 变更已确认')
      }

      if (actionKey === 'edit_change') {
        await this.service.editChange(scope, requireTargetId(request), request.input)
        return success('BOM change updated', 'BOM 变更已修改')
      }

      if (actionKey === 'reject_change') {
        await this.service.rejectChange(scope, requireTargetId(request), request.input)
        return success('BOM change rejected', 'BOM 变更已拒绝')
      }

      if (actionKey === 'submit_review') {
        await this.service.submitReview(scope, requireWorkOrderId(request))
        return success('BOM review submitted', 'BOM 审核已提交')
      }

      if (actionKey === 'commit_bom') {
        const result = await this.service.commitApprovedChanges(scope, requireWorkOrderId(request))
        return {
          ...success('BOM created', 'BOM 已创建'),
          data: result
        }
      }

      if (actionKey === 'delete_material_tree') {
        const rootId = requireTargetId(request)
        const knowledgebaseChunkResult = await this.deleteKnowledgebaseChunksForBom(context, rootId)
        const result = await this.materialItemService.delete(rootId, scope)
        return {
          ...success('BOM import deleted', 'BOM 导入已删除'),
          data: {
            rootId,
            deletedCount: result.affected ?? 0,
            deletedKnowledgebaseChunkCount: knowledgebaseChunkResult.deletedCount,
            knowledgebaseCleanupWarnings: knowledgebaseChunkResult.warnings
          }
        }
      }

      if (actionKey === 'upsert_manual_product_profile') {
        const title = getStringInput(request.input, 'title')
        const rootId = getStringInput(request.input, 'rootId')
        if (!title) {
          throw new Error('title is required')
        }
        const basicProfileText = getStringInput(
          request.input,
          'basicProfileText'
        )
        const relationProfileText = getStringInput(request.input, 'relationProfileText')
        const tableProfileText = getStringInput(
          request.input,
          'tableProfileText'
        )
        const basicAttributes = getProductProfileBasicAttributesInput(request.input)
        if (
          !basicProfileText &&
          !relationProfileText &&
          !tableProfileText &&
          !basicAttributes?.length
        ) {
          throw new Error('At least one product profile text field or basic attribute is required')
        }
        const result = await this.materialItemService.upsertManualProductProfile(scope, {
          profileId: getStringInput(request.input, 'profileId'),
          profileKey: getStringInput(request.input, 'profileKey'),
          title,
          ...(rootId ? { rootId } : {}),
          itemNumber: getStringInput(request.input, 'itemNumber'),
          version: getStringInput(request.input, 'version'),
          productCode: getStringInput(request.input, 'productCode'),
          basicProfileText,
          relationProfileText,
          tableProfileText,
          ...(basicAttributes ? { basicAttributes } : {}),
          summary: getStringInput(request.input, 'summary'),
          status: normalizeProductProfileStatus(getStringInput(request.input, 'status')),
          sourceNote: getStringInput(request.input, 'sourceNote')
        })
        return {
          ...success('Manual product profile was saved', '人工成品画像已保存'),
          data: {
            productProfileId: result.id,
            profileKey: result.profileKey,
            title: result.title,
            status: result.status,
            itemNumber: result.itemNumber,
            productCode: result.productCode,
            version: result.version
          }
        }
      }

      if (actionKey === 'delete_manual_product_profile') {
        const profileId = getStringInput(request.input, 'profileId') ?? requireTargetId(request)
        const result = await this.materialItemService.deleteManualProductProfile(scope, profileId)
        return {
          ...success('Manual product profile was deleted', '人工成品画像已删除'),
          data: {
            productProfileId: profileId,
            deletedCount: result.affected ?? 0
          }
        }
      }

      if (actionKey === 'upsert_material_master') {
        const result = await this.technicalNoticeService.upsertMaterialMaster(scope, {
          materialId: getStringInput(request.input, 'materialId') ?? optionalString(request.targetId),
          materialNo: getStringInput(request.input, 'materialNo'),
          materialName: getStringInput(request.input, 'materialName'),
          specification: getStringInput(request.input, 'specification'),
          category: getStringInput(request.input, 'category'),
          unit: getStringInput(request.input, 'unit'),
          status: normalizeMaterialMasterStatus(getStringInput(request.input, 'status')) ?? 'active',
          isStandard: getBooleanInput(request.input, 'isStandard'),
          aliases: getStringArrayInput(request.input, 'aliases'),
          keywords: getStringArrayInput(request.input, 'keywords'),
          characteristics: getMaterialCharacteristicsInput(request.input, 'characteristics'),
          description: getStringInput(request.input, 'description'),
          sourceNote: getStringInput(request.input, 'sourceNote')
        })
        return {
          ...success('Material master record was saved', '物料主数据已保存'),
          data: result
        }
      }

      if (actionKey === 'confirm_material_master_merge') {
        const result = await this.technicalNoticeService.confirmMaterialMasterMerge(scope, {
          standardMaterialMasterId:
            getStringInput(request.input, 'standardMaterialMasterId') ?? optionalString(request.targetId),
          standardMaterialNo: getStringInput(request.input, 'standardMaterialNo'),
          mergeMaterialMasterIds: getStringArrayInput(request.input, 'mergeMaterialMasterIds'),
          mergeMaterialNos: getStringArrayInput(request.input, 'mergeMaterialNos'),
          profilePatch: getMaterialProfilePatchInput(request.input),
          source: getMaterialMergeSourceInput(request.input),
          reviewComment: getStringInput(request.input, 'reviewComment')
        })
        return {
          ...success('Material master merge was confirmed', '物料归并已确认'),
          data: result
        }
      }

      if (actionKey === 'unmerge_material_master') {
        const result = await this.technicalNoticeService.unmergeMaterialMaster(scope, {
          mappingId: getStringInput(request.input, 'mappingId') ?? optionalString(request.targetId),
          materialMasterId: getStringInput(request.input, 'materialMasterId'),
          materialNo: getStringInput(request.input, 'materialNo'),
          reviewComment: getStringInput(request.input, 'reviewComment')
        })
        return {
          ...success('Material master merge was removed', '物料归并已取消'),
          data: result
        }
      }

      if (actionKey === 'get_material_master_merge_group') {
        const result = await this.technicalNoticeService.getMaterialMasterMergeGroup(scope, {
          standardMaterialMasterId:
            getStringInput(request.input, 'standardMaterialMasterId') ?? optionalString(request.targetId),
          standardMaterialNo: getStringInput(request.input, 'standardMaterialNo'),
          materialMasterId: getStringInput(request.input, 'materialMasterId'),
          materialNo: getStringInput(request.input, 'materialNo')
        })
        return {
          ...success('Material master merge group loaded', '物料归并组已加载'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'search_standard_material_masters') {
        const result = await this.technicalNoticeService.searchStandardMaterialMasters(scope, {
          query: getStringInput(request.input, 'query'),
          materialNo: getStringInput(request.input, 'materialNo'),
          materialName: getStringInput(request.input, 'materialName'),
          status: normalizeMaterialMasterStatus(getStringInput(request.input, 'status')),
          standardOnly: true,
          limit: getNumberInput(request.input, 'limit')
        })
        return {
          ...success('Standard material masters loaded', '标准物料已加载'),
          data: {
            items: result,
            total: result.length
          },
          refresh: false
        }
      }

      if (actionKey === 'prepare_material_master_similarity_ai_chat_message') {
        const result = await this.technicalNoticeService.prepareMaterialMasterSimilarityChatMessage(scope, {
          materialMasterId: getStringInput(request.input, 'materialMasterId') ?? optionalString(request.targetId),
          materialNo: getStringInput(request.input, 'materialNo'),
          topK: getNumberInput(request.input, 'topK')
        })
        return {
          ...success('Material similarity AI search message is ready', '相似物料 AI 查找消息已准备'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'mark_material_master_similarity_dispatched') {
        const result = await this.technicalNoticeService.markMaterialMasterSimilarityDispatched(scope, {
          materialMasterId: getStringInput(request.input, 'materialMasterId') ?? optionalString(request.targetId),
          materialNo: getStringInput(request.input, 'materialNo'),
          clientMessageId: getStringInput(request.input, 'clientMessageId') ?? '',
          conversationId: getStringInput(request.input, 'conversationId'),
          threadId: getStringInput(request.input, 'threadId')
        })
        return {
          ...success('Material similarity AI request was dispatched', '相似物料AI请求已发送'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'mark_material_master_similarity_failed') {
        const result = await this.technicalNoticeService.markMaterialMasterSimilarityFailed(scope, {
          materialMasterId: getStringInput(request.input, 'materialMasterId') ?? optionalString(request.targetId),
          materialNo: getStringInput(request.input, 'materialNo'),
          clientMessageId: getStringInput(request.input, 'clientMessageId') ?? '',
          errorMessage: getStringInput(request.input, 'errorMessage')
        })
        return {
          ...success('Material similarity AI request failed', '相似物料AI请求已失败'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'get_material_master_similarity_review') {
        const result = await this.technicalNoticeService.getMaterialMasterSimilarityReview(scope, {
          materialMasterId: getStringInput(request.input, 'materialMasterId') ?? optionalString(request.targetId),
          materialNo: getStringInput(request.input, 'materialNo'),
          clientMessageId: getStringInput(request.input, 'clientMessageId')
        })
        return {
          ...success('Material similarity AI review loaded', '相似物料AI推荐已加载'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'reindex_material_masters_to_knowledgebase') {
        const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
        const result = await this.technicalNoticeService.reindexMaterialMastersToKnowledgebase(
          scope,
          {
            knowledgebaseIds: getStringArrayInput(request.input, 'knowledgebaseIds')
          },
          {
            knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
            xpertId: context.hostId,
            agentKey: getAgentKey(context),
            knowledgebaseIds: knowledgebaseOptions.map((item) => item.id).filter((id): id is string => Boolean(id))
          }
        )
        return {
          ...success('Material master knowledgebase reindex completed', '物料知识库索引已重建'),
          data: {
            results: result
          }
        }
      }

      if (actionKey === 'prepare_imported_bom_profile_ai_understanding_chat_message') {
        const result = await this.materialItemService.prepareProfileUnderstandingChatMessage(scope, {
          rootId: getStringInput(request.input, 'rootId') ?? requireTargetId(request),
          superBomVersionId: getStringInput(request.input, 'superBomVersionId') ?? '',
          limit: getNumberInput(request.input, 'limit')
        })
        return {
          ...success('Imported BOM AI understanding message is ready', '导入BOM AI理解消息已准备'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'mark_imported_bom_profile_understanding_dispatched') {
        const result = await this.materialItemService.markAiProfileUnderstandingDispatched(scope, {
          rootId: getStringInput(request.input, 'rootId') ?? requireTargetId(request),
          conversationId: getStringInput(request.input, 'conversationId'),
          threadId: getStringInput(request.input, 'threadId'),
          clientMessageId: getStringInput(request.input, 'clientMessageId')
        })
        return {
          ...success(
            'Imported BOM AI understanding message was sent to Assistant',
            '导入BOM AI理解消息已发送到 Assistant'
          ),
          data: serializeMaterialRoot(result)
        }
      }

      if (actionKey === 'mark_imported_bom_profile_understanding_failed') {
        const result = await this.materialItemService.markAiProfileUnderstandingFailed(scope, {
          rootId: getStringInput(request.input, 'rootId') ?? requireTargetId(request),
          clientMessageId: getStringInput(request.input, 'clientMessageId'),
          errorMessage: getStringInput(request.input, 'errorMessage')
        })
        return {
          ...success('Imported BOM AI understanding dispatch failed', '导入BOM AI理解发送失败'),
          data: serializeMaterialRoot(result)
        }
      }

      if (actionKey === 'review_imported_bom_profile_attributes') {
        const result = await this.requirePbomProfileReviewService().reviewAttributes(scope, {
          rootId: getStringInput(request.input, 'rootId') ?? requireTargetId(request),
          attributeKeys: getStringArrayInput(request.input, 'attributeKeys') ?? [],
          decision: normalizePbomProfileAttributeReviewDecision(getStringInput(request.input, 'decision'))
        })
        return {
          ...success('PBOM profile attributes reviewed', 'PBOM 画像属性已审核'),
          data: result
        }
      }

      if (actionKey === 'activate_imported_bom_profile') {
        const result = await this.requirePbomProfileReviewService().activateProfile(
          scope,
          getStringInput(request.input, 'rootId') ?? requireTargetId(request)
        )
        return {
          ...success('PBOM profile confirmed and activated', 'PBOM 画像已确认并启用'),
          data: result
        }
      }

      if (actionKey === 'accept_match') {
        await this.matcherService.reviewMatch(scope, requireTargetId(request), {
          reviewStatus: 'accepted',
          selectedCandidateKey: getStringInput(request.input, 'selectedCandidateKey')
        })
        return success('BOM match accepted', 'BOM 匹配已采纳')
      }

      if (actionKey === 'reject_match') {
        await this.matcherService.reviewMatch(scope, requireTargetId(request), {
          reviewStatus: 'rejected',
          reviewComment: getStringInput(request.input, 'reviewComment')
        })
        return success('BOM match rejected', 'BOM 匹配已驳回')
      }

      if (actionKey === 'prepare_match_ai_review_chat_message') {
        const result = await this.matcherService.prepareMatchAiReviewChatMessage(scope, {
          matchId: getStringInput(request.input, 'matchId') ?? requireTargetId(request),
          limit: getNumberInput(request.input, 'limit')
        })
        return {
          ...success('BOM match AI review message is ready', 'BOM 匹配 AI 复核消息已准备'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'mark_match_ai_review_dispatched') {
        const result = await this.matcherService.markMatchAiReviewDispatched(scope, {
          matchId: getStringInput(request.input, 'matchId') ?? requireTargetId(request),
          conversationId: getStringInput(request.input, 'conversationId'),
          threadId: getStringInput(request.input, 'threadId'),
          clientMessageId: getStringInput(request.input, 'clientMessageId')
        })
        return {
          ...success('BOM match AI review message was sent to Assistant', 'BOM 匹配 AI 复核消息已发送到 Assistant'),
          data: result
        }
      }

      if (actionKey === 'mark_match_ai_review_failed') {
        const result = await this.matcherService.markMatchAiReviewFailed(scope, {
          matchId: getStringInput(request.input, 'matchId') ?? requireTargetId(request),
          clientMessageId: getStringInput(request.input, 'clientMessageId'),
          errorMessage: getStringInput(request.input, 'errorMessage')
        })
        return {
          ...success('BOM match AI review dispatch failed', 'BOM 匹配 AI 复核发送失败'),
          data: result
        }
      }

      if (actionKey === 'match_contract_products') {
        const payload = await normalizeMatchInput(request.input, scope, this.contractDocumentService)
        const knowledgebaseOptions = await this.getWorkspaceKnowledgebaseOptions(context)
        payload.knowledgebaseGraphStatuses = Object.fromEntries(
          (payload.knowledgebaseIds ?? []).map((id) => {
            const option = knowledgebaseOptions.find((item) => item.id === id)
            return [
              id,
              {
                graphRagEnabled: option?.graphRag?.enabled === true,
                graphStatus: option?.graphStatus ?? null,
                retrievalMode: normalizeKnowledgebaseRetrievalMode(option?.graphRag?.['mode'])
              }
            ]
          })
        )
        const result = await this.matcherService.matchContractProducts(payload, scope, {
          knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
        })
        return {
          ...success('Contract product matching completed', '合同成品匹配已完成'),
          data: {
            runId: result.runId,
            contractNo: result.matches?.[0]?.contractNo,
            retrievalProvider: result.retrievalProvider,
            recallProviders: result.recallProviders,
            warningCount: result.warnings.length,
            matchCount: result.total,
            warnings: result.warnings
          }
        }
      }

      if (actionKey === 'index_imported_boms_to_knowledgebase') {
        const knowledgebaseId = getStringInput(request.input, 'knowledgebaseId')
        const result = await this.matcherService.indexImportedBomsToKnowledgebase(
          {
            knowledgebaseId,
            rootIds: getStringArrayInput(request.input, 'rootIds'),
            limit: getNumberInput(request.input, 'limit'),
            indexVersion: getNumberInput(request.input, 'indexVersion') === 2 ? 2 : undefined,
            chunkMode: 'root'
          },
          scope,
          {
            knowledgebase: this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability),
            xpertId: context.hostId,
            agentKey: getAgentKey(context),
            knowledgebaseIds: knowledgebaseId ? [knowledgebaseId] : [],
            executionId: getStringInput(request.input, 'executionId'),
            threadId: getStringInput(request.input, 'threadId')
          }
        )
        return {
          ...success('Imported BOM roots were indexed', '已索引导入BOM到知识库'),
          data: result
        }
      }

      if (actionKey === 'generate_contract_pbom') {
        const result = await this.pbomGenerationService.generateContractPbom(scope, {
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          contractNo:
            getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo'),
          runId: getStringInput(request.input, 'runId') ?? getStringParameter(request.parameters, 'runId'),
          force: getBooleanInput(request.input, 'force')
        })
        return {
          ...success('PBOM snapshot generated', 'PBOM 快照已生成'),
          data: {
            generatedPbomId: result.id,
            pbomNo: result.pbomNo,
            status: result.status,
            contractId: result.contractId,
            contractNo: result.contractNo,
            runId: result.sourceRunId,
            productCount: result.snapshot?.statistics.productCount ?? 0,
            warnings: result.warnings ?? []
          }
        }
      }

      if (actionKey === 'reparse_contract_document') {
        const result = await this.contractDocumentService.startReparseContract(
          scope,
          {
            contractId:
              getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
            contractNo:
              getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo'),
            reparseJobId: getStringInput(request.input, 'reparseJobId'),
            referencePackageId: getStringInput(request.input, 'referencePackageId'),
            referencePackageCode: getStringInput(request.input, 'referencePackageCode'),
            referencePackageVersion: getStringInput(request.input, 'referencePackageVersion'),
            referenceBindingMode: normalizeContractReferenceBindingMode(
              getStringInput(request.input, 'referenceBindingMode')
            ),
            forceReferencePackage: getBooleanInput(request.input, 'forceReferencePackage')
          },
          {
            assistantTask: this.runtimeCapabilities?.get(AssistantTaskRuntimeCapability),
            xpertId: context.hostId,
            agentKey: getAgentKey(context),
            conversationId: getStringParameter(request.parameters, 'conversationId'),
            projectId: getStringParameter(request.parameters, 'projectId')
          }
        )
        return {
          ...success('Contract reparse task started', '合同重新解析任务已启动'),
          data: result
        }
      }

      if (actionKey === 'delete_contract_document') {
        const result = await this.contractDocumentService.deleteContract(scope, {
          contractId:
            getStringInput(request.input, 'contractId') ??
            optionalString(request.targetId) ??
            getStringParameter(request.parameters, 'contractId'),
          contractNo:
            getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo')
        })
        const matchDeletedCount = await this.matcherService.deleteMatchesForContract(scope, {
          contractNo: result.contractNo
        })
        return {
          ...success('Contract deleted', '合同已删除'),
          data: {
            ...result,
            matchDeletedCount
          }
        }
      }

      if (actionKey === 'delete_contract_product_line') {
        const result = await this.contractDocumentService.deleteContractProductLine(scope, {
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          contractNo:
            getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo'),
          lineNo: getStringInput(request.input, 'lineNo')
        })
        const matchDeletedCount = await this.matcherService.deleteMatchesForContractLine(scope, {
          contractNo: result.contractNo,
          lineNo: result.deletedLineNo
        })
        return {
          ...success('Contract product line deleted', '合同行已删除'),
          data: {
            ...result,
            matchDeletedCount
          }
        }
      }

      if (actionKey === 'prepare_contract_reparse_chat_message') {
        const result = await this.contractDocumentService.prepareReparseChatMessage(scope, {
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          contractNo:
            getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo'),
          reparseJobId: getStringInput(request.input, 'reparseJobId'),
          referencePackageId: getStringInput(request.input, 'referencePackageId'),
          referencePackageCode: getStringInput(request.input, 'referencePackageCode'),
          referencePackageVersion: getStringInput(request.input, 'referencePackageVersion'),
          referenceBindingMode: normalizeContractReferenceBindingMode(
            getStringInput(request.input, 'referenceBindingMode')
          ),
          forceReferencePackage: getBooleanInput(request.input, 'forceReferencePackage')
        })
        return {
          success: true,
          refresh: false,
          data: result
        }
      }

      if (actionKey === 'mark_contract_reparse_dispatched') {
        const result = await this.contractDocumentService.markReparseJobDispatched(scope, {
          reparseJobId: getStringInput(request.input, 'reparseJobId'),
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          conversationId: getStringInput(request.input, 'conversationId'),
          threadId: getStringInput(request.input, 'threadId'),
          clientMessageId: getStringInput(request.input, 'clientMessageId')
        })
        return {
          ...success('Contract reparse message was sent to Assistant', '合同重新解析消息已发送到 Assistant'),
          data: result
        }
      }

      if (actionKey === 'mark_contract_reparse_failed') {
        const result = await this.contractDocumentService.failReparseJob(scope, {
          reparseJobId: getStringInput(request.input, 'reparseJobId'),
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          errorMessage: getStringInput(request.input, 'errorMessage')
        })
        return {
          ...success('Contract reparse dispatch failed', '合同重新解析发送失败'),
          data: result
        }
      }

      if (actionKey === 'rebuild_contract_technical_differences') {
        const result = await this.contractDocumentService.rebuildTechnicalDifferences(scope, {
          contractId:
            getStringInput(request.input, 'contractId') ?? getStringParameter(request.parameters, 'contractId'),
          contractNo:
            getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo')
        })
        return {
          ...success('Contract technical difference records were rebuilt', '合同技术差异记录已重建'),
          data: result
        }
      }

      if (actionKey === 'review_contract_technical_difference') {
        const status = getStringInput(request.input, 'status')
        const result = await this.contractDocumentService.reviewTechnicalDifference(scope, requireTargetId(request), {
          status:
            status === 'confirmed' || status === 'ignored' || status === 'needs_correction' || status === 'pending'
              ? status
              : 'pending',
          reviewComment: getStringInput(request.input, 'reviewComment')
        })
        return {
          ...success('Contract technical difference reviewed', '合同技术差异已审核'),
          data: result
        }
      }

      return failure('Unsupported action', '不支持的操作')
    } catch (error) {
      const message = getActionErrorMessage(error, 'Action failed')
      return {
        success: false,
        message: text(message, message)
      }
    }
  }

  async executeViewFileAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest,
    file: XpertViewFileActionFile
  ): Promise<XpertViewActionResult> {
    if (viewKey === BOM_REFERENCE_LIBRARY_VIEW_KEY) {
      try {
        const scope = scopeFromContext(context)
        if (actionKey === 'upload_reference_package') {
          const referenceLibrary = this.requireReferenceLibraryService()
          const knowledgebaseDocuments = this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
          if (!knowledgebaseDocuments) {
            throw new Error('knowledgebase document runtime capability is not available')
          }
          const knowledgebaseId =
            getStringInput(request.input, 'knowledgebaseId') ??
            getStringParameter(request.parameters, 'knowledgebaseId')
          if (!knowledgebaseId) {
            throw new Error('knowledgebaseId is required')
          }
          const uploadFile = normalizeKnowledgebaseUploadFile(file)
          const packageCode =
            getStringInput(request.input, 'packageCode') ??
            inferReferencePackageUploadCode(uploadFile.originalname ?? uploadFile.mimetype ?? 'reference-package')
          const packageInput = {
            packageCode,
            name: getStringInput(request.input, 'name'),
            customerName: getStringInput(request.input, 'customerName'),
            projectNo: getStringInput(request.input, 'projectNo'),
            version: getStringInput(request.input, 'version'),
            description: getStringInput(request.input, 'description'),
            knowledgebaseId
          }
          const metadata = compactMetadata({
            documentType: 'contract-reference-source',
            packageCode,
            customerName: packageInput.customerName,
            projectNo: packageInput.projectNo
          })
          const path = buildReferencePackageKnowledgebasePath(packageCode, uploadFile.originalname)
          const result = isReferenceArchiveFile(uploadFile.originalname, uploadFile.mimetype)
            ? await (async () => {
                const imported = await knowledgebaseDocuments.importArchive({
                  knowledgebaseId,
                  file: uploadFile,
                  path,
                  packageCode,
                  metadata,
                  process: true
                })
                if (imported.unsupported) {
                  throw new Error(imported.warnings?.join(' ') || 'Unsupported archive type')
                }
                return referenceLibrary.createReferencePackageFromKnowledgebaseDocuments(
                  {
                    ...packageInput,
                    archive: imported.archive,
                    documents: imported.documents,
                    warnings: [
                      ...(imported.warnings ?? []),
                      ...((imported.skipped ?? []).length
                        ? [`${imported.skipped.length} archive entries were skipped during import.`]
                        : [])
                    ],
                    processingStarted: imported.processingStarted
                  },
                  scope
                )
              })()
            : await (async () => {
                const uploaded = await knowledgebaseDocuments.uploadFile({
                  knowledgebaseId,
                  file: uploadFile,
                  path
                })
                const created = await knowledgebaseDocuments.createDocuments({
                  knowledgebaseId,
                  documents: [
                    {
                      name: uploaded.name,
                      type: getReferenceFileExtension(uploaded.name),
                      sourceType: 'local-file',
                      filePath: uploaded.filePath,
                      fileUrl: uploaded.fileUrl,
                      mimeType: uploaded.mimeType,
                      size: uploaded.size,
                      metadata: {
                        ...metadata,
                        sourceHash: uploaded.sourceHash ?? ''
                      }
                    }
                  ],
                  process: true
                })
                return referenceLibrary.createReferencePackageFromKnowledgebaseDocuments(
                  {
                    ...packageInput,
                    archive: uploaded,
                    documents: created.documents,
                    processingStarted: created.processingStarted
                  },
                  scope
                )
              })()
          return {
            ...success('Reference package was imported into the Knowledgebase', '资料包已导入知识库'),
            data: result,
            refresh: true
          }
        }

        return failure('Unsupported file action', '不支持的文件操作')
      } catch (error) {
        const message = getActionErrorMessage(error, 'File action failed')
        return {
          success: false,
          message: text(message, message)
        }
      }
    }

    if (!isBomReviewViewKey(viewKey) && !isBomProductProfileViewKey(viewKey) && !isBomPbomLibraryViewKey(viewKey)) {
      return failure('Unsupported view', '不支持的视图')
    }
    if (!isBomPbomLibraryViewKey(viewKey) || !BOM_PBOM_LIBRARY_FILE_ACTION_KEYS.has(actionKey)) {
      return failure('Unsupported Standard PBOM library file action', '不支持的标准 PBOM 库文件操作')
    }

    try {
      const scope = scopeFromContext(context)
      if (actionKey === 'preview_material_excel') {
        const result = await this.materialExcelImportService.preview(file, scope)
        return {
          ...success('BOM Excel preview is ready', 'BOM Excel 预览已生成'),
          data: result,
          refresh: false
        }
      }

      if (actionKey === 'commit_material_excel') {
        const result = await this.materialExcelImportService.commit(file, scope)
        return {
          ...success('BOM Excel import completed', 'BOM Excel 已导入'),
          data: result,
          refresh: true
        }
      }

      return failure('Unsupported file action', '不支持的文件操作')
    } catch (error) {
      const message = getActionErrorMessage(error, 'File action failed')
      return {
        success: false,
        message: text(message, message)
      }
    }
  }

  private async resolveSourceDocumentFile(scope: BomDocumentScope, request: XpertViewActionRequest) {
    const sourceDocument =
      normalizeSourceDocumentInput(readObjectInput(request.input, 'sourceDocument')) ??
      normalizeSourceDocumentInput(request.input ?? null)

    const contractId = getStringInput(request.input, 'contractId') ?? request.targetId
    const contractNo =
      getStringInput(request.input, 'contractNo') ?? getStringParameter(request.parameters, 'contractNo')
    const resolved = await this.contractDocumentService.findParsedContractSourceDocument(scope, {
      contractId,
      contractNo,
      sourceDocument: sourceDocument ?? undefined
    })

    return this.resolveOpenableFile(resolved.sourceDocument)
  }

  private async resolveReferenceSourceDocumentFile(request: XpertViewActionRequest) {
    const sourceDocument =
      normalizeReferenceSourceDocumentInput(readObjectInput(request.input, 'sourceDocument')) ??
      normalizeReferenceSourceDocumentInput(request.input ?? null)
    if (!sourceDocument) {
      throw new Error('Reference source document file reference is unavailable')
    }

    if (sourceDocument.knowledgeDocumentId) {
      const knowledgebaseDocuments = this.runtimeCapabilities?.get(KnowledgebaseDocumentsRuntimeCapability)
      if (knowledgebaseDocuments?.getDocumentStatus) {
        const status = await knowledgebaseDocuments.getDocumentStatus({
          knowledgebaseId: sourceDocument.knowledgebaseId,
          documentIds: [sourceDocument.knowledgeDocumentId]
        })
        const knowledgeDocument = status.documents?.[0]
        if (knowledgeDocument) {
          return this.resolveOpenableFile({
            role: sourceDocument.role,
            name: optionalString(knowledgeDocument.name) ?? sourceDocument.name,
            hash: sourceDocument.hash,
            pages: sourceDocument.pages,
            fileId: sourceDocument.fileId,
            fileAssetId: sourceDocument.fileAssetId,
            storageFileId: sourceDocument.storageFileId,
            url: optionalString(knowledgeDocument.fileUrl) ?? sourceDocument.url,
            fileUrl: optionalString(knowledgeDocument.fileUrl) ?? sourceDocument.fileUrl,
            previewUrl: sourceDocument.previewUrl,
            mimeType: optionalString(knowledgeDocument.mimeType) ?? sourceDocument.mimeType,
            size: parseFiniteNumber(knowledgeDocument.size) ?? sourceDocument.size
          })
        }
      }
    }

    return this.resolveOpenableFile(sourceDocument)
  }

  private async resolveOpenableFile(sourceDocument: BomContractSourceDocument) {
    const directUrl =
      optionalString(sourceDocument.previewUrl) ??
      optionalString(sourceDocument.fileUrl) ??
      optionalString(sourceDocument.url)
    if (directUrl) {
      return {
        id:
          optionalString(sourceDocument.fileAssetId) ??
          optionalString(sourceDocument.fileId) ??
          optionalString(sourceDocument.storageFileId) ??
          directUrl,
        fileId: optionalString(sourceDocument.fileId),
        fileAssetId: optionalString(sourceDocument.fileAssetId),
        storageFileId: optionalString(sourceDocument.storageFileId),
        name: optionalString(sourceDocument.name) ?? 'source-document',
        mimeType: optionalString(sourceDocument.mimeType),
        size: sourceDocument.size,
        url: directUrl,
        previewUrl: directUrl
      }
    }

    const fileApi = this.runtimeCapabilities?.get(FileRuntimeCapability)
    if (!fileApi?.resolveFile) {
      throw new Error('File preview resolver is unavailable')
    }

    const resolvedFile = await fileApi.resolveFile({
      id:
        optionalString(sourceDocument.fileAssetId) ??
        optionalString(sourceDocument.fileId) ??
        optionalString(sourceDocument.storageFileId),
      fileId: optionalString(sourceDocument.fileId),
      fileAssetId: optionalString(sourceDocument.fileAssetId),
      storageFileId: optionalString(sourceDocument.storageFileId),
      name: optionalString(sourceDocument.name),
      mimeType: optionalString(sourceDocument.mimeType),
      size:
        typeof sourceDocument.size === 'number' && Number.isFinite(sourceDocument.size)
          ? sourceDocument.size
          : undefined,
      url: optionalString(sourceDocument.url),
      fileUrl: optionalString(sourceDocument.fileUrl),
      previewUrl: optionalString(sourceDocument.previewUrl)
    })

    const url = optionalString(resolvedFile?.previewUrl) ?? optionalString(resolvedFile?.url)
    if (!resolvedFile || !url) {
      throw new Error('Source document file URL is unavailable')
    }

    return {
      id: resolvedFile.id,
      fileId: resolvedFile.fileId,
      fileAssetId: resolvedFile.fileAssetId,
      storageFileId: resolvedFile.storageFileId,
      name: resolvedFile.name,
      mimeType: resolvedFile.mimeType,
      size: resolvedFile.size,
      url,
      previewUrl: resolvedFile.previewUrl ?? url
    }
  }

  private requireConfigService() {
    if (!this.configService) {
      throw new Error('BOM algorithm config service is unavailable')
    }
    return this.configService
  }

  private requireReferenceLibraryService() {
    if (!this.referenceLibraryService) {
      throw new Error('BOM reference library service is unavailable')
    }
    return this.referenceLibraryService
  }

  private requirePbomProfileReviewService() {
    if (!this.pbomProfileReviewService) {
      throw new Error('PBOM profile review service is unavailable')
    }
    return this.pbomProfileReviewService
  }

  private async getWorkspaceKnowledgebaseOptions(context: XpertResolvedViewHostContext) {
    const workspaceId =
      typeof context.workspaceId === 'string' && context.workspaceId.trim() ? context.workspaceId.trim() : undefined
    const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
    if (!workspaceId || !knowledgebase?.list) {
      return []
    }

    const items = await knowledgebase.list({
      workspaceId,
      limit: 100
    })

    return items.map((item) => ({
      id: item.id,
      label: item.name?.trim() || item.id,
      name: item.name,
      type: item.type,
      status: item.status,
      permission: item.permission,
      workspaceId: item.workspaceId,
      graphRag: item.graphRag ?? null,
      graphStatus: item.graphStatus ?? null
    }))
  }

  private async deleteKnowledgebaseChunksForBom(context: XpertResolvedViewHostContext, rootId: string) {
    const warnings: string[] = []
    const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
    if (!knowledgebase?.deleteChunks) {
      return { deletedCount: 0, warnings }
    }

    const xpertId = optionalString(context.hostId)
    const agentKey = getAgentKey(context)
    if (!xpertId || !agentKey) {
      return {
        deletedCount: 0,
        warnings: ['Knowledgebase chunk cleanup skipped because hostId or agentKey is unavailable.']
      }
    }

    const options = await this.getWorkspaceKnowledgebaseOptions(context)
    const knowledgebaseIds = options.map((item) => item.id).filter((id): id is string => !!id)
    let deletedCount = 0
    for (const knowledgebaseId of knowledgebaseIds) {
      try {
        const result = await knowledgebase.deleteChunks({
          xpertId,
          agentKey,
          knowledgebaseIds: [knowledgebaseId],
          knowledgebaseId,
          writeKeyPrefix: `${BOM_PRODUCT_PROFILE_DOCUMENT_TYPE}:v2:${rootId}:`
        })
        deletedCount += result.deletedCount ?? 0
      } catch (error) {
        warnings.push(`Knowledgebase '${knowledgebaseId}' cleanup failed: ${getErrorMessage(error)}`)
      }
    }

    return { deletedCount, warnings }
  }
}

function scopeFromContext(context: XpertResolvedViewHostContext): BomDocumentScope {
  return {
    tenantId: context.tenantId,
    organizationId: context.organizationId,
    userId: context.userId,
    assistantId: context.hostId
  }
}

function requireTargetId(request: XpertViewActionRequest) {
  const targetId = request.targetId?.trim()
  if (!targetId) {
    throw new Error('Target BOM change is required')
  }
  return targetId
}

function requireWorkOrderId(request: XpertViewActionRequest) {
  const inputWorkOrderId = getStringInput(request.input, 'workOrderId')
  const parameterWorkOrderId = getStringParameter(request.parameters, 'workOrderId')
  const workOrderId = inputWorkOrderId ?? parameterWorkOrderId
  if (!workOrderId) {
    throw new Error('BOM work order is required')
  }
  return workOrderId
}

function requireYamlInput(request: XpertViewActionRequest) {
  const value = request.input?.['yaml']
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('YAML config is required')
  }
  return value
}

function getStringParameter(parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined, key: string) {
  const value = parameters?.[key]
  const normalized = Array.isArray(value) ? value[0] : value
  return typeof normalized === 'string' && normalized.trim() ? normalized.trim() : undefined
}

function getNumberParameter(parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined, key: string) {
  const value = parameters?.[key]
  const normalized = Array.isArray(value) ? value[0] : value
  if (typeof normalized === 'number' && Number.isFinite(normalized)) {
    return normalized
  }
  if (typeof normalized === 'string' && normalized.trim()) {
    const parsed = Number(normalized)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function getBooleanParameter(parameters: Record<string, XpertViewScalar | XpertViewScalar[]> | undefined, key: string) {
  const value = parameters?.[key]
  const normalized = Array.isArray(value) ? value[0] : value
  if (typeof normalized === 'boolean') {
    return normalized
  }
  if (typeof normalized === 'string') {
    if (normalized === 'true') return true
    if (normalized === 'false') return false
  }
  return undefined
}

function getStringInput(input: Record<string, unknown> | null | undefined, key: string) {
  const value = input?.[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function getProductProfileBasicAttributesInput(
  input: Record<string, unknown> | null | undefined
): BomProductProfileBasicAttribute[] | undefined {
  const value = input?.['basicAttributes']
  if (!Array.isArray(value)) {
    return undefined
  }
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return []
    }
    const record = entry as Record<string, unknown>
    const key = getStringInput(record, 'key')
    const attributeValue = getStringInput(record, 'value')
    if (!key || !attributeValue) {
      return []
    }
    const status = getStringInput(record, 'status')
    const confidence = typeof record['confidence'] === 'number' && Number.isFinite(record['confidence'])
      ? record['confidence']
      : undefined
    return [{
      key,
      value: attributeValue,
      label: getStringInput(record, 'label'),
      normalizedValue: getStringInput(record, 'normalizedValue'),
      unit: getStringInput(record, 'unit'),
      category: getStringInput(record, 'category'),
      source: getStringInput(record, 'source'),
      status: status === 'pending' || status === 'confirmed' || status === 'missing' || status === 'derived'
        ? status
        : undefined,
      description: getStringInput(record, 'description'),
      evidenceText: getStringInput(record, 'evidenceText'),
      confidence
    } satisfies BomProductProfileBasicAttribute]
  })
}

function getBooleanInput(input: Record<string, unknown> | null | undefined, key: string) {
  const value = input?.[key]
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'string') {
    if (value === 'true') return true
    if (value === 'false') return false
  }
  return undefined
}

function normalizeReferencePackageStatus(value: string | undefined) {
  if (
    value === 'draft' ||
    value === 'ingesting' ||
    value === 'reviewing' ||
    value === 'active' ||
    value === 'archived' ||
    value === 'failed'
  ) {
    return value
  }
  return undefined
}

function normalizeProductProfileStatus(value: string | undefined): BomProductProfileStatus | undefined {
  if (
    value === 'pending' ||
    value === 'confirmed' ||
    value === 'active' ||
    value === 'archived' ||
    value === 'failed'
  ) {
    return value
  }
  return undefined
}

function normalizePbomProfileAttributeReviewDecision(value: string | undefined): 'confirmed' | 'pending' {
  if (value === 'confirmed' || value === 'pending') return value
  throw new Error("decision must be 'confirmed' or 'pending'")
}

function normalizeMaterialMasterStatus(value: string | undefined): BomMaterialMasterStatus | undefined {
  if (value === 'active' || value === 'inactive') {
    return value
  }
  return undefined
}

function normalizeTechnicalNoticeRetrievalProvider(
  value: string | undefined
): 'internal' | 'knowledgebase' | 'dual' | 'multi' | undefined {
  if (value === 'internal' || value === 'knowledgebase' || value === 'dual' || value === 'multi') {
    return value
  }
  return undefined
}

function normalizeTechnicalNoticeLineReviewStatus(
  value: string | undefined
): BomTechnicalNoticeLineReviewStatus {
  if (value === 'pending' || value === 'confirmed' || value === 'modified' || value === 'rejected') {
    return value
  }
  return 'pending'
}

function normalizeContractReferenceBindingMode(value: string | undefined): BomContractReferenceBindingMode | undefined {
  return value === 'uploaded_sources' || value === 'reference_package' || value === 'auto_matched' || value === 'none'
    ? value
    : undefined
}

function normalizeKnowledgebaseRetrievalMode(value: unknown): BomKnowledgebaseRetrievalMode | undefined {
  return value === 'vector' || value === 'graph' || value === 'hybrid' ? value : undefined
}

function readObjectInput(input: Record<string, unknown> | null | undefined, key: string) {
  const value = input?.[key]
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

type ReferenceSourceDocumentFileReference = BomContractSourceDocument & {
  knowledgeDocumentId?: string
  knowledgebaseId?: string
}

function normalizeSourceDocumentInput(value: Record<string, unknown> | null): BomContractSourceDocument | null {
  if (!value) {
    return null
  }
  const rawRole = optionalString(value['role'])
  const role: BomContractSourceDocument['role'] =
    rawRole === 'contract' || rawRole === 'technical_agreement' || rawRole === 'drawing' || rawRole === 'other'
      ? rawRole
      : 'other'
  const sourceDocument = {
    role,
    name: optionalString(value['name']),
    hash: optionalString(value['hash']),
    pages: typeof value['pages'] === 'string' || typeof value['pages'] === 'number' ? value['pages'] : undefined,
    textDigest: optionalString(value['textDigest']),
    fileId: optionalString(value['fileId']),
    fileAssetId: optionalString(value['fileAssetId']),
    storageFileId: optionalString(value['storageFileId']),
    url: optionalString(value['url']),
    fileUrl: optionalString(value['fileUrl']),
    previewUrl: optionalString(value['previewUrl']),
    mimeType: optionalString(value['mimeType']),
    size: typeof value['size'] === 'number' && Number.isFinite(value['size']) ? value['size'] : undefined
  }
  const hasMeaningfulSelector = Boolean(
    sourceDocument.name ||
    sourceDocument.hash ||
    sourceDocument.textDigest ||
    sourceDocument.fileId ||
    sourceDocument.fileAssetId ||
    sourceDocument.storageFileId ||
    sourceDocument.url ||
    sourceDocument.fileUrl ||
    sourceDocument.previewUrl
  )
  return hasMeaningfulSelector ? sourceDocument : null
}

function normalizeReferenceSourceDocumentInput(
  value: Record<string, unknown> | null
): ReferenceSourceDocumentFileReference | null {
  if (!value) {
    return null
  }
  const rawRole = optionalString(value['role'])
  const role: BomContractSourceDocument['role'] =
    rawRole === 'contract' || rawRole === 'technical_agreement' || rawRole === 'drawing' || rawRole === 'other'
      ? rawRole
      : 'other'
  const relativePath = optionalString(value['relativePath'])
  const directRelativeUrl = relativePath && /^https?:\/\//i.test(relativePath) ? relativePath : undefined
  const sourceDocument: ReferenceSourceDocumentFileReference = {
    role,
    name: optionalString(value['name']) ?? optionalString(value['fileName']),
    hash: optionalString(value['hash']),
    pages: typeof value['pages'] === 'string' || typeof value['pages'] === 'number' ? value['pages'] : undefined,
    textDigest: optionalString(value['textDigest']),
    fileId: optionalString(value['fileId']),
    fileAssetId: optionalString(value['fileAssetId']),
    storageFileId: optionalString(value['storageFileId']),
    url: optionalString(value['url']) ?? directRelativeUrl,
    fileUrl: optionalString(value['fileUrl']),
    previewUrl: optionalString(value['previewUrl']),
    mimeType: optionalString(value['mimeType']),
    size: parseFiniteNumber(value['size']),
    knowledgeDocumentId: optionalString(value['knowledgeDocumentId']),
    knowledgebaseId: optionalString(value['knowledgebaseId'])
  }
  const hasMeaningfulSelector = Boolean(
    sourceDocument.name ||
    sourceDocument.hash ||
    sourceDocument.textDigest ||
    sourceDocument.fileId ||
    sourceDocument.fileAssetId ||
    sourceDocument.storageFileId ||
    sourceDocument.url ||
    sourceDocument.fileUrl ||
    sourceDocument.previewUrl ||
    sourceDocument.knowledgeDocumentId
  )
  return hasMeaningfulSelector ? sourceDocument : null
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normalizeKnowledgebaseUploadFile(file: XpertViewFileActionFile) {
  const rawBuffer = (file as XpertViewFileActionFile & { buffer?: unknown }).buffer
  const candidateBuffer = rawBuffer as any
  let buffer: Buffer | undefined
  if (Buffer.isBuffer(candidateBuffer)) {
    buffer = candidateBuffer
  } else if (candidateBuffer instanceof ArrayBuffer) {
    buffer = Buffer.from(candidateBuffer)
  } else if (ArrayBuffer.isView(candidateBuffer)) {
    buffer = Buffer.from(candidateBuffer.buffer, candidateBuffer.byteOffset, candidateBuffer.byteLength)
  }
  if (!buffer?.length) {
    throw new Error('file buffer is required')
  }
  const fileLike = file as XpertViewFileActionFile & {
    originalname?: string
    name?: string
    mimetype?: string
    type?: string
    size?: number
  }
  return {
    buffer,
    originalname: optionalString(fileLike.originalname) ?? optionalString(fileLike.name) ?? 'reference-package-upload',
    mimetype: optionalString(fileLike.mimetype) ?? optionalString(fileLike.type),
    size: typeof fileLike.size === 'number' && Number.isFinite(fileLike.size) ? fileLike.size : buffer.length
  }
}

function isReferenceArchiveFile(fileName: string | undefined, mimeType: string | undefined) {
  const lowerName = (fileName ?? '').toLowerCase()
  const lowerMime = (mimeType ?? '').toLowerCase()
  return (
    /\.(zip|rar|7z|tar|tar\.gz|tgz|gz)$/i.test(lowerName) || /zip|rar|7z|x-7z|x-tar|gzip|compressed/.test(lowerMime)
  )
}

function buildReferencePackageKnowledgebasePath(packageCode: string | undefined, fileName: string | undefined) {
  const folder =
    sanitizeReferencePathSegment(packageCode) ??
    sanitizeReferencePathSegment(inferReferencePackageUploadCode(fileName ?? 'reference-package')) ??
    'reference-package'
  return posixPath.join('contract-reference-packages', folder)
}

function inferReferencePackageUploadCode(fileName: string) {
  const baseName = stripReferenceUploadExtension(posixPath.basename(fileName))
  const projectMatch = baseName.match(/\b(?:[A-Z]{0,4}\d{2}[A-Z]\d{3,}|[A-Z]{2,}\d{2}[A-Z]\d{3,})\b/i)
  if (projectMatch?.[0]) {
    return projectMatch[0].toUpperCase()
  }
  return sanitizeReferencePathSegment(baseName)
}

function stripReferenceUploadExtension(fileName: string) {
  return fileName
    .replace(/\.(tar\.gz|tar\.bz2|tar\.xz)$/i, '')
    .replace(/\.[^.]+$/i, '')
    .trim()
}

function sanitizeReferencePathSegment(value: string | undefined) {
  const normalized = optionalString(value)
    ?.replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return optionalString(normalized)
}

function getReferenceFileExtension(fileName: string | undefined) {
  const baseName = posixPath.basename(fileName ?? '')
  const ext = baseName.includes('.') ? baseName.split('.').pop()?.trim().toLowerCase() : undefined
  return optionalString(ext)
}

function compactMetadata(input: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined && value !== null && value !== '')
  ) as Record<string, string>
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

function getNumberInput(input: Record<string, unknown> | null | undefined, key: string) {
  return parseFiniteNumber(input?.[key])
}

function parseFiniteNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function getStringArrayInput(input: Record<string, unknown> | null | undefined, key: string) {
  const value = input?.[key]
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return undefined
}

interface MaterialCharacteristicObject {
  key?: unknown
  label?: unknown
  value?: unknown
  unit?: unknown
  category?: unknown
  source?: unknown
}

interface MaterialProfilePatchObject {
  materialName?: unknown
  specification?: unknown
  category?: unknown
  unit?: unknown
  aliases?: unknown
  keywords?: unknown
  characteristics?: unknown
  description?: unknown
  sourceNote?: unknown
}

interface MaterialMergeSourceObject {
  technicalNoticeLineId?: unknown
  contractMatchId?: unknown
  candidateKey?: unknown
  reviewComment?: unknown
}

function getMaterialCharacteristicsInput(
  input: Record<string, unknown> | null | undefined,
  key: string
): BomMaterialCharacteristic[] | undefined {
  const value = input?.[key]
  return normalizeMaterialCharacteristics(value)
}

function getMaterialProfilePatchInput(input: Record<string, unknown> | null | undefined): BomMaterialMasterProfilePatch | undefined {
  const value = input?.['profilePatch']
  if (!isMaterialProfilePatchObject(value)) {
    return undefined
  }
  const patch: BomMaterialMasterProfilePatch = {
    materialName: optionalString(value.materialName),
    specification: optionalString(value.specification),
    category: optionalString(value.category),
    unit: optionalString(value.unit),
    aliases: normalizeStringArrayValue(value.aliases),
    keywords: normalizeStringArrayValue(value.keywords),
    characteristics: normalizeMaterialCharacteristics(value.characteristics),
    description: optionalString(value.description),
    sourceNote: optionalString(value.sourceNote)
  }
  return hasMaterialProfilePatchValue(patch) ? patch : undefined
}

function getMaterialMergeSourceInput(input: Record<string, unknown> | null | undefined): BomMaterialMasterMergeSource | undefined {
  const value = input?.['source']
  if (!isMaterialMergeSourceObject(value)) {
    return undefined
  }
  const source: BomMaterialMasterMergeSource = {
    technicalNoticeLineId: optionalString(value.technicalNoticeLineId),
    contractMatchId: optionalString(value.contractMatchId),
    candidateKey: optionalString(value.candidateKey),
    reviewComment: optionalString(value.reviewComment)
  }
  return source.technicalNoticeLineId || source.contractMatchId || source.candidateKey || source.reviewComment
    ? source
    : undefined
}

function isMaterialProfilePatchObject(value: unknown): value is MaterialProfilePatchObject {
  return typeof value === 'object' && value !== null
}

function isMaterialMergeSourceObject(value: unknown): value is MaterialMergeSourceObject {
  return typeof value === 'object' && value !== null
}

function isMaterialCharacteristicObject(value: unknown): value is MaterialCharacteristicObject {
  return typeof value === 'object' && value !== null
}

function normalizeMaterialCharacteristics(value: unknown): BomMaterialCharacteristic[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  const items = value
    .filter(isMaterialCharacteristicObject)
    .map((item) => ({
      key: optionalString(item.key) ?? '',
      label: optionalString(item.label),
      value: optionalString(item.value) ?? '',
      unit: optionalString(item.unit),
      category: optionalString(item.category),
      source: optionalString(item.source)
    }))
    .filter((item) => item.key && item.value)
  return items.length ? items : undefined
}

function normalizeStringArrayValue(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean)
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(/[,，\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return undefined
}

function hasMaterialProfilePatchValue(patch: BomMaterialMasterProfilePatch) {
  return Boolean(
    patch.materialName ||
      patch.specification ||
      patch.category ||
      patch.unit ||
      patch.aliases?.length ||
      patch.keywords?.length ||
      patch.characteristics?.length ||
      patch.description ||
      patch.sourceNote
  )
}

async function normalizeMatchInput(
  input: Record<string, unknown> | null | undefined,
  scope: BomDocumentScope,
  contractDocumentService: BomContractDocumentService
): Promise<MatchContractProductsInput> {
  const contractId = getStringInput(input, 'contractId')
  const inputContract = isRecord(input?.['contract'])
    ? (input['contract'] as MatchContractProductsInput['contract'])
    : undefined
  const inputContractNo = getStringInput(input, 'contractNo') ?? inputContract?.contractNo
  const rawProducts = input?.['products']
  let contract = inputContract
  let products = Array.isArray(rawProducts)
    ? (rawProducts.map((item) => (isRecord(item) ? item : {})) as MatchContractProductsInput['products'])
    : []

  if (contractId || (!products.length && inputContractNo)) {
    const saved = await contractDocumentService.getContractForMatch(scope, {
      contractId,
      contractNo: inputContractNo
    })
    contract = {
      ...saved.contract,
      ...contract
    }
    products = saved.products
  }

  if (!products.length) {
    throw new Error('Contract product rows are required')
  }

  const retrievalProvider = getStringInput(input, 'retrievalProvider')
  const retrievalMode = getStringInput(input, 'retrievalMode')
  const scoreThreshold = getNumberInput(input, 'scoreThreshold')
  const knowledgebaseId = getStringInput(input, 'knowledgebaseId')
  const ontologyResourceId = getStringInput(input, 'ontologyResourceId')
  return {
    contractId,
    contract,
    products,
    retrievalProvider:
      retrievalProvider === 'internal' ||
      retrievalProvider === 'knowledgebase' ||
      retrievalProvider === 'ontology' ||
      retrievalProvider === 'dual' ||
      retrievalProvider === 'multi'
        ? retrievalProvider
        : undefined,
    knowledgebaseIds: getStringArrayInput(input, 'knowledgebaseIds') ?? (knowledgebaseId ? [knowledgebaseId] : []),
    ontologyResourceId,
    retrievalMode:
      retrievalMode === 'vector' || retrievalMode === 'graph' || retrievalMode === 'hybrid' ? retrievalMode : undefined,
    scoreThreshold: scoreThreshold == null ? undefined : scoreThreshold,
    topK: getNumberInput(input, 'topK'),
    persist: input?.['persist'] === false ? false : true
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function getAgentKey(context: XpertResolvedViewHostContext) {
  const agent = getAgentHostState(context)
  const key = agent['key']
  if (typeof key === 'string' && key.trim()) {
    return key.trim()
  }

  const snapshot = context.hostSnapshot
  const snapshotAgent = isRecord(snapshot) ? snapshot['agent'] : undefined
  if (!isRecord(snapshotAgent)) {
    return undefined
  }
  const snapshotKey = snapshotAgent['key']
  return typeof snapshotKey === 'string' && snapshotKey.trim() ? snapshotKey.trim() : undefined
}

function getAgentHostState(context: XpertResolvedViewHostContext): Record<string, unknown> {
  const agent = context.hostState?.['agent']
  if (!isRecord(agent)) {
    return {}
  }
  return agent
}

function serializeMaterialRoot(item: BomMaterialItem) {
  const productProfile = (item as BomMaterialItem & { productProfile?: BomProductProfile }).productProfile
  return {
    id: item.id,
    itemNumber: item.itemNumber,
    name: item.name,
    chineseDescription: item.chineseDescription,
    version: item.version,
    importedAt: item.importedAt,
    sourceFileName: item.sourceFileName ? repairBomFileNameEncoding(item.sourceFileName) : item.sourceFileName,
    sourceFileHash: item.sourceFileHash,
    worksheetName: item.worksheetName,
    status: item.status,
    materialType: item.materialType,
    aiProfile: item.aiProfile,
    productProfile
  }
}

function requireWorkspacePathPrefix(fileKey: string, folder: string): string {
  const normalizedKey = fileKey.trim()
  if (!normalizedKey.startsWith(`${folder}/`) || normalizedKey.includes('..')) {
    throw new Error('Workspace export file is not available for this view')
  }
  return normalizedKey
}

function isBomReviewViewKey(viewKey: string) {
  return viewKey === BOM_DOCUMENT_INTAKE_VIEW_KEY || viewKey === BOM_DOCUMENT_INTAKE_PUBLIC_VIEW_KEY
}

function isBomProductProfileViewKey(viewKey: string) {
  return viewKey === BOM_PRODUCT_PROFILE_VIEW_KEY || viewKey === BOM_PRODUCT_PROFILE_PUBLIC_VIEW_KEY
}

function isBomPbomLibraryViewKey(viewKey: string) {
  return viewKey === BOM_PBOM_LIBRARY_VIEW_KEY || viewKey === BOM_PBOM_LIBRARY_PUBLIC_VIEW_KEY
}

function isBomTechnicalNoticeViewKey(viewKey: string) {
  return viewKey === BOM_TECHNICAL_NOTICE_VIEW_KEY || viewKey === BOM_TECHNICAL_NOTICE_PUBLIC_VIEW_KEY
}

async function readPackageFile(packageName: string, relativePath: string) {
  const packageRoot = dirname(requireFromHere.resolve(`${packageName}/package.json`))
  return readFile(join(packageRoot, relativePath), 'utf8')
}

function success(en_US: string, zh_Hans: string): XpertViewActionResult {
  return {
    success: true,
    message: text(en_US, zh_Hans),
    refresh: true
  }
}

function failure(en_US: string, zh_Hans: string): XpertViewActionResult {
  return {
    success: false,
    message: text(en_US, zh_Hans)
  }
}

function getActionErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) {
    return error.message
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim()
  }
  return fallback
}

import type { JsonSchemaObjectType } from '@xpert-ai/contracts'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { z } from 'zod'

const text = (en_US: string, zh_Hans: string) => ({ en_US, zh_Hans })

const DEFAULT_RECALL_TIMEOUT_MS = 15000

export type BomDocumentIntakeMatchField =
  | 'model'
  | 'frameSize'
  | 'powerKw'
  | 'poles'
  | 'voltage'
  | 'frequency'
  | 'insulationClass'
  | 'explosionProofGrade'
  | 'coolingMethod'
  | 'environment'
  | 'protectionGrade'
  | 'mountingMode'
  | 'rotationDirection'
  | 'terminalBoxInletMode'
  | 'terminalBoxPosition'

export type BomDocumentIntakeMatchRetrievalProvider = 'internal' | 'knowledgebase' | 'ontology' | 'dual' | 'multi'
export type BomDocumentIntakeKnowledgebaseRetrievalMode = 'vector' | 'graph' | 'hybrid'

export interface BomDocumentIntakeComponentKeywordConfig {
  key: string
  label: string
  keywords: string[]
}

export interface BomDocumentIntakeMatchingConfig {
  defaultTopK: number
  maxTopK: number
  defaultRetrievalProvider: BomDocumentIntakeMatchRetrievalProvider
  defaultRetrievalMode: BomDocumentIntakeKnowledgebaseRetrievalMode
  fieldWeights: Record<string, number>
  scoring: {
    structuredWeight: number
    protocolWeight: number
    componentWeight: number
    latestBonus: number
    knowledgebaseProfileWeight: number
    knowledgebaseScoreWeight: number
    knowledgebaseProfileBonus: number
    metadataProfileWeight: number
    metadataKnowledgebaseWeight: number
    ontologyScoreWeight: number
    ontologyTextWeight: number
  }
  recall: {
    expansionMultiplier: number
    minCandidates: number
    maxProfiles: number
    knowledgebaseGraphWeight: number
    knowledgebaseThresholdPadding: number
    fallbackScoreStart: number
    fallbackScoreStep: number
    fallbackScoreMin: number
  }
  fieldScoring: {
    containsScore: number
    bomTextContainsScore: number
    textContainsFallbackScore: number
    numericCloseTolerance: number
    numericCloseScore: number
    numericLooseTolerance: number
    numericLooseScore: number
    voltagePartialScore: number
    matchedThreshold: number
    conflictThreshold: number
    candidateOnlyScore: number
    componentUncertainScore: number
    componentConflictScore: number
  }
  merge: {
    twoProviderBonus: number
    threeProviderBonus: number
  }
  confidence: {
    autoRecommendThreshold: number
    reviewThreshold: number
    scoreWeight: number
    defaultMargin: number
    maxMargin: number
    marginWeight: number
    baseBonus: number
    conflictPenaltyPerItem: number
    maxConflictPenalty: number
    valueConflictPenalty: number
    otherTechnicalDifferencePenalty: number
    maxTechnicalConflictPenalty: number
    missingPenaltyPerItem: number
    maxMissingPenalty: number
    uncertainPenaltyPerItem: number
    maxUncertainPenalty: number
  }
  protocolKeywords: string[]
  componentKeywords: BomDocumentIntakeComponentKeywordConfig[]
}

export interface BomDocumentIntakeMaterialMatchingConfig {
  defaultTopK: number
  maxTopK: number
  defaultRetrievalProvider: Exclude<BomDocumentIntakeMatchRetrievalProvider, 'ontology'>
  defaultRetrievalMode: BomDocumentIntakeKnowledgebaseRetrievalMode
  recall: {
    expansionMultiplier: number
    minCandidates: number
    knowledgebaseThresholdPadding: number
  }
  merge: {
    twoProviderBonus: number
    threeProviderBonus: number
  }
  confidence: {
    autoRecommendThreshold: number
    reviewThreshold: number
  }
  fieldWeights: {
    materialNo: number
    materialName: number
    specification: number
    aliases: number
    keywords: number
    category: number
    unit: number
    description: number
  }
}

export interface ResolvedBomDocumentIntakePluginConfig {
  apiBaseUrl?: string
  defaultOntologyResourceId?: string
  timeoutMs: number
  matching: BomDocumentIntakeMatchingConfig
  materialMatching: BomDocumentIntakeMaterialMatchingConfig
  drawingCharacteristics: BomDrawingCharacteristicsConfig
  materialOntology: BomMaterialOntologyRuntimeConfig
}

export interface BomMaterialOntologyRuntimeConfig {
  enabled: boolean
  knowledgebaseId?: string
  embeddingProfileVersion: string
  recallThreshold: number
  reviewThreshold: number
  identityTopK: number
  specificationTopK: number
  applicationTopK: number
}

export const DEFAULT_BOM_MATERIAL_ONTOLOGY_CONFIG: BomMaterialOntologyRuntimeConfig = {
  enabled: true,
  embeddingProfileVersion: 'material-ontology:v2',
  recallThreshold: 0.55,
  reviewThreshold: 0.7,
  identityTopK: 50,
  specificationTopK: 50,
  applicationTopK: 50
}

export interface BomDrawingCharacteristicsConfig {
  enabled: boolean
  autoDispatch: boolean
  ontologyResourceId?: string
  classificationThreshold: number
  classificationMargin: number
  validationThreshold: number
  includeEvidenceSheet: boolean
  similarity: BomDrawingSimilarityConfig
}

export interface BomDrawingSimilarityConfig {
  enabled: boolean
  knowledgebaseId?: string
  topK: number
  minScore: number
  structuredWeight: number
  semanticWeight: number
  needsReviewPenalty: number
}

export const DEFAULT_BOM_DRAWING_MATERIAL_CONFIG: BomDrawingCharacteristicsConfig = {
  enabled: true,
  autoDispatch: true,
  classificationThreshold: 0.9,
  classificationMargin: 0.15,
  validationThreshold: 0.9,
  includeEvidenceSheet: true,
  similarity: {
    enabled: true,
    topK: 10,
    minScore: 0.25,
    structuredWeight: 0.7,
    semanticWeight: 0.3,
    needsReviewPenalty: 0.85
  }
}

export const DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG: BomDocumentIntakeMatchingConfig = {
  defaultTopK: 5,
  maxTopK: 10,
  defaultRetrievalProvider: 'dual',
  defaultRetrievalMode: 'hybrid',
  fieldWeights: {
    model: 14,
    explosionProofGrade: 13,
    frameSize: 12,
    powerKw: 10,
    poles: 10,
    voltage: 7,
    mountingMode: 6,
    coolingMethod: 5,
    protectionGrade: 5,
    environment: 4,
    terminalBoxInletMode: 4,
    terminalBoxPosition: 3,
    insulationClass: 3,
    frequency: 2,
    rotationDirection: 2
  },
  scoring: {
    structuredWeight: 0.72,
    protocolWeight: 0.08,
    componentWeight: 0.15,
    latestBonus: 0.02,
    knowledgebaseProfileWeight: 0.76,
    knowledgebaseScoreWeight: 0.24,
    knowledgebaseProfileBonus: 0.02,
    metadataProfileWeight: 0.65,
    metadataKnowledgebaseWeight: 0.35,
    ontologyScoreWeight: 0.88,
    ontologyTextWeight: 0.12
  },
  recall: {
    expansionMultiplier: 4,
    minCandidates: 12,
    maxProfiles: 500,
    knowledgebaseGraphWeight: 0.35,
    knowledgebaseThresholdPadding: 0.2,
    fallbackScoreStart: 0.78,
    fallbackScoreStep: 0.035,
    fallbackScoreMin: 0.35
  },
  fieldScoring: {
    containsScore: 0.8,
    bomTextContainsScore: 0.3,
    textContainsFallbackScore: 0.3,
    numericCloseTolerance: 0.03,
    numericCloseScore: 0.8,
    numericLooseTolerance: 0.1,
    numericLooseScore: 0.5,
    voltagePartialScore: 0.8,
    matchedThreshold: 0.7,
    conflictThreshold: 0.35,
    candidateOnlyScore: 0.3,
    componentUncertainScore: 0.55,
    componentConflictScore: 0.25
  },
  merge: {
    twoProviderBonus: 0.035,
    threeProviderBonus: 0.055
  },
  confidence: {
    autoRecommendThreshold: 0.85,
    reviewThreshold: 0.7,
    scoreWeight: 0.86,
    defaultMargin: 0.08,
    maxMargin: 0.2,
    marginWeight: 0.7,
    baseBonus: 0.06,
    conflictPenaltyPerItem: 0.04,
    maxConflictPenalty: 0.18,
    valueConflictPenalty: 0.06,
    otherTechnicalDifferencePenalty: 0.02,
    maxTechnicalConflictPenalty: 0.18,
    missingPenaltyPerItem: 0.025,
    maxMissingPenalty: 0.16,
    uncertainPenaltyPerItem: 0.01,
    maxUncertainPenalty: 0.08
  },
  protocolKeywords: [
    'SKF',
    'NSK',
    'RAL7035',
    'RAL7024',
    '不锈钢格兰',
    '防雨罩',
    '铸铝风扇',
    '注油嘴',
    '接地螺栓孔',
    '长城7008',
    '机身外',
    'PT100',
    '测温',
    '加热带',
    '防潮加热器',
    '顶右',
    '顶左',
    '右下',
    '右上',
    '左下',
    '左上'
  ],
  componentKeywords: [
    { key: 'terminalBox', label: '接线盒', keywords: ['接线盒', 'terminal box'] },
    { key: 'bearing', label: '轴承', keywords: ['轴承', 'bearing', 'skf', 'nsk'] },
    { key: 'fan', label: '风扇', keywords: ['风扇', 'fan'] },
    { key: 'gland', label: '格兰', keywords: ['格兰', 'gland'] },
    { key: 'rainCover', label: '防雨罩', keywords: ['防雨罩', '雨罩', 'rain cover'] },
    { key: 'oilNozzle', label: '注油嘴', keywords: ['注油嘴', '油嘴'] },
    { key: 'temperatureSensor', label: '测温系统', keywords: ['PT100', '测温', '温度传感器'] },
    { key: 'heater', label: '加热系统', keywords: ['加热带', '加热器', '防潮加热'] },
    { key: 'painting', label: '涂装/颜色', keywords: ['RAL', '油漆', '颜色', '涂装'] },
    { key: 'stator', label: '定子', keywords: ['定子', 'stator'] },
    { key: 'rotor', label: '转子', keywords: ['转子', 'rotor'] },
    { key: 'winding', label: '绕组', keywords: ['绕组', '线圈', 'winding'] },
    { key: 'flange', label: '法兰', keywords: ['法兰', 'flange'] }
  ]
}

export const DEFAULT_BOM_DOCUMENT_INTAKE_MATERIAL_MATCHING_CONFIG: BomDocumentIntakeMaterialMatchingConfig = {
  defaultTopK: 5,
  maxTopK: 10,
  defaultRetrievalProvider: 'dual',
  defaultRetrievalMode: 'hybrid',
  recall: {
    expansionMultiplier: 4,
    minCandidates: 12,
    knowledgebaseThresholdPadding: 0.2
  },
  merge: {
    twoProviderBonus: 0.035,
    threeProviderBonus: 0.055
  },
  confidence: {
    autoRecommendThreshold: 0.85,
    reviewThreshold: 0.7
  },
  fieldWeights: {
    materialNo: 0.34,
    materialName: 0.2,
    specification: 0.14,
    aliases: 0.12,
    keywords: 0.08,
    category: 0.05,
    unit: 0.03,
    description: 0.04
  }
}

const MATCHING_CONFIG_YAML_COMMENTS: { [path: string]: string } = {
  defaultTopK: '默认候选 BOM 数量，用于未指定 topK 的匹配请求。',
  maxTopK: '候选 BOM 数量上限，防止一次召回过多结果。',
  defaultRetrievalProvider: '默认召回来源，可选 internal、knowledgebase、ontology、dual、multi。',
  defaultRetrievalMode: '知识库召回模式，可选 vector、graph、hybrid。',
  fieldWeights: '结构化字段权重；值越高，该字段越影响候选排序。',
  'fieldWeights.model': '电机系列/型号权重，用于区分整机产品系列。',
  'fieldWeights.explosionProofGrade': '防爆等级权重，影响化工、防爆等合规场景匹配。',
  'fieldWeights.frameSize': '机座号权重，影响机械接口和安装尺寸匹配。',
  'fieldWeights.powerKw': '功率权重，用于匹配订货核心功率参数。',
  'fieldWeights.poles': '极数权重，用于匹配转速相关参数。',
  'fieldWeights.voltage': '电压权重，用于匹配额定电压或多电压要求。',
  'fieldWeights.mountingMode': '安装方式权重，例如 B3、B5、V1。',
  'fieldWeights.coolingMethod': '冷却方式权重，例如 IC411、IC416。',
  'fieldWeights.protectionGrade': '防护等级权重，例如 IP55、IP65。',
  'fieldWeights.environment': '使用环境/防腐等级权重，例如户外、WF1、WF2。',
  'fieldWeights.terminalBoxInletMode': '接线盒进线方式权重。',
  'fieldWeights.terminalBoxPosition': '接线盒位置权重，例如顶右、左上。',
  'fieldWeights.insulationClass': '绝缘等级权重，例如 F、H。',
  'fieldWeights.frequency': '频率权重，例如 50Hz、60Hz。',
  'fieldWeights.rotationDirection': '旋转方向权重。',
  scoring: '候选总分的组成权重和来源融合参数。',
  'scoring.structuredWeight': '结构化铭牌字段相似度在候选总分中的占比。',
  'scoring.protocolWeight': '协议/备注技术要求命中在候选总分中的占比。',
  'scoring.componentWeight': '部件关键词命中在候选总分中的占比。',
  'scoring.latestBonus': '较新物料或档案的轻微加分。',
  'scoring.knowledgebaseProfileWeight': '知识库召回中结构化画像得分占比。',
  'scoring.knowledgebaseScoreWeight': '知识库原始召回得分占比。',
  'scoring.knowledgebaseProfileBonus': '知识库画像命中时的额外加分。',
  'scoring.metadataProfileWeight': '元数据来源中结构化画像得分占比。',
  'scoring.metadataKnowledgebaseWeight': '元数据来源中知识库相关得分占比。',
  'scoring.ontologyScoreWeight': '本体召回中结构化得分占比。',
  'scoring.ontologyTextWeight': '本体召回中文本相似得分占比。',
  recall: '召回阶段的候选扩展、阈值和兜底评分参数。',
  'recall.expansionMultiplier': '按 topK 扩展召回数量的倍数。',
  'recall.minCandidates': '召回阶段至少保留的候选数量。',
  'recall.maxProfiles': '最多加载和参与排序的 BOM 画像数量。',
  'recall.knowledgebaseGraphWeight': '知识库混合召回中图谱分数权重。',
  'recall.knowledgebaseThresholdPadding': '知识库阈值放宽量，用于保留边缘候选。',
  'recall.fallbackScoreStart': '兜底候选起始分。',
  'recall.fallbackScoreStep': '兜底候选按排名递减的步长。',
  'recall.fallbackScoreMin': '兜底候选最低分。',
  fieldScoring: '单字段相似度、冲突判定和缺失候选的评分规则。',
  'fieldScoring.containsScore': '字段值包含匹配时的得分。',
  'fieldScoring.bomTextContainsScore': 'BOM 原文包含目标值时的得分。',
  'fieldScoring.textContainsFallbackScore': '普通文本包含匹配的兜底得分。',
  'fieldScoring.numericCloseTolerance': '数值近似匹配的相对误差阈值。',
  'fieldScoring.numericCloseScore': '数值近似匹配得分。',
  'fieldScoring.numericLooseTolerance': '数值宽松匹配的相对误差阈值。',
  'fieldScoring.numericLooseScore': '数值宽松匹配得分。',
  'fieldScoring.voltagePartialScore': '电压部分命中时的得分。',
  'fieldScoring.matchedThreshold': '字段得分达到该阈值时视为匹配。',
  'fieldScoring.conflictThreshold': '字段得分低于该阈值时视为冲突。',
  'fieldScoring.candidateOnlyScore': '只有候选侧有值时的默认得分。',
  'fieldScoring.componentUncertainScore': '同类组件存在但属性无法确认时的组件得分。',
  'fieldScoring.componentConflictScore': '同类组件存在但属性明确冲突时的组件得分。',
  merge: '多召回来源合并后的加分参数。',
  'merge.twoProviderBonus': '两个召回来源同时命中同一候选时的加分。',
  'merge.threeProviderBonus': '三个召回来源同时命中同一候选时的加分。',
  confidence: '最终推荐置信度和人工复核阈值。',
  'confidence.autoRecommendThreshold': '置信度达到该值时可自动推荐。',
  'confidence.reviewThreshold': '低于自动推荐但高于该值时进入人工复核。',
  'confidence.scoreWeight': '候选相似度在最终置信度中的权重。',
  'confidence.defaultMargin': '第一名和第二名分差缺失时使用的默认差距。',
  'confidence.maxMargin': '分差贡献的最大截断值。',
  'confidence.marginWeight': '候选分差在最终置信度中的权重。',
  'confidence.baseBonus': '基础置信度加分。',
  'confidence.conflictPenaltyPerItem': '每个基础字段冲突带来的置信度扣分。',
  'confidence.maxConflictPenalty': '基础字段冲突扣分上限。',
  'confidence.valueConflictPenalty': '关键值冲突的额外扣分。',
  'confidence.otherTechnicalDifferencePenalty': '其他技术差异的扣分。',
  'confidence.maxTechnicalConflictPenalty': '技术差异扣分上限。',
  'confidence.missingPenaltyPerItem': '每个缺失项带来的置信度扣分。',
  'confidence.maxMissingPenalty': '缺失项扣分上限。',
  'confidence.uncertainPenaltyPerItem': '每个待确认项带来的轻量置信度扣分。',
  'confidence.maxUncertainPenalty': '待确认项扣分上限。',
  protocolKeywords: '协议/备注中用于识别附加技术要求的关键词。',
  componentKeywords: '部件关键词配置；每项包含 key、label、keywords，用于识别部件要求。'
}

const MATERIAL_MATCHING_CONFIG_YAML_COMMENTS: { [path: string]: string } = {
  defaultTopK: '技术通知单目标物料匹配默认返回的候选数量。',
  maxTopK: '技术通知单目标物料匹配允许的候选数量上限。',
  defaultRetrievalProvider: '默认召回来源，可选 internal、knowledgebase、dual、multi。',
  defaultRetrievalMode: '知识库召回模式，可选 vector、graph、hybrid。',
  recall: '召回扩展和知识库候选保留参数。',
  'recall.expansionMultiplier': 'TopK 扩展倍数，用于召回更多候选再排序。',
  'recall.minCandidates': '最少召回候选数下限。',
  'recall.knowledgebaseThresholdPadding': '知识库阈值放宽量，用于保留边缘候选。',
  merge: '多路召回合并加分策略。',
  'merge.twoProviderBonus': '双路召回命中同一候选时的加分。',
  'merge.threeProviderBonus': '三路召回命中同一候选时的加分。',
  confidence: '自动推荐与人工复核阈值。',
  'confidence.autoRecommendThreshold': '自动写入 matched 的置信度阈值。',
  'confidence.reviewThreshold': '进入 ambiguous 的默认参考阈值。',
  fieldWeights: '内部物料主数据匹配的字段权重。',
  'fieldWeights.materialNo': '物料号权重。',
  'fieldWeights.materialName': '物料名称权重。',
  'fieldWeights.specification': '规格型号权重。',
  'fieldWeights.aliases': '别名权重。',
  'fieldWeights.keywords': '关键词权重。',
  'fieldWeights.category': '分类权重。',
  'fieldWeights.unit': '单位权重。',
  'fieldWeights.description': '说明权重。'
}

export const DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML = addYamlComments(
  stringifyYaml(DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG).trimEnd(),
  MATCHING_CONFIG_YAML_COMMENTS
)

export const DEFAULT_BOM_DOCUMENT_INTAKE_MATERIAL_MATCHING_YAML = addYamlComments(
  stringifyYaml(DEFAULT_BOM_DOCUMENT_INTAKE_MATERIAL_MATCHING_CONFIG).trimEnd(),
  MATERIAL_MATCHING_CONFIG_YAML_COMMENTS
)

const FIELD_WEIGHT_KEY_ALIASES = {
  power_kw: 'powerKw',
  voltage_v: 'voltage',
  pole: 'poles',
  frame_size: 'frameSize',
  mounting: 'mountingMode',
  explosion_proof: 'explosionProofGrade',
  frequency_hz: 'frequency',
  protection_class: 'protectionGrade',
  insulation_class: 'insulationClass',
  cooling_method: 'coolingMethod'
} as const

const MATCHING_CONFIG_KEYS = new Set([
  'defaultTopK',
  'maxTopK',
  'defaultRetrievalProvider',
  'defaultRetrievalMode',
  'fieldWeights',
  'scoring',
  'recall',
  'fieldScoring',
  'merge',
  'confidence',
  'protocolKeywords',
  'componentKeywords'
])

const MATERIAL_MATCHING_CONFIG_KEYS = new Set([
  'defaultTopK',
  'maxTopK',
  'defaultRetrievalProvider',
  'defaultRetrievalMode',
  'recall',
  'merge',
  'confidence',
  'fieldWeights'
])

const fieldWeightsSchema = z.record(z.string(), z.number())

const matchingScoringSchema = z.object({
  structuredWeight: z.number().optional(),
  protocolWeight: z.number().optional(),
  componentWeight: z.number().optional(),
  latestBonus: z.number().optional(),
  knowledgebaseProfileWeight: z.number().optional(),
  knowledgebaseScoreWeight: z.number().optional(),
  knowledgebaseProfileBonus: z.number().optional(),
  metadataProfileWeight: z.number().optional(),
  metadataKnowledgebaseWeight: z.number().optional(),
  ontologyScoreWeight: z.number().optional(),
  ontologyTextWeight: z.number().optional()
})

const matchingRecallSchema = z.object({
  expansionMultiplier: z.number().positive().optional(),
  minCandidates: z.number().int().positive().optional(),
  maxProfiles: z.number().int().positive().optional(),
  knowledgebaseGraphWeight: z.number().min(0).max(1).optional(),
  knowledgebaseThresholdPadding: z.number().min(0).max(1).optional(),
  fallbackScoreStart: z.number().min(0).max(1).optional(),
  fallbackScoreStep: z.number().min(0).max(1).optional(),
  fallbackScoreMin: z.number().min(0).max(1).optional()
})

const matchingFieldScoringSchema = z.object({
  containsScore: z.number().min(0).max(1).optional(),
  bomTextContainsScore: z.number().min(0).max(1).optional(),
  textContainsFallbackScore: z.number().min(0).max(1).optional(),
  numericCloseTolerance: z.number().min(0).optional(),
  numericCloseScore: z.number().min(0).max(1).optional(),
  numericLooseTolerance: z.number().min(0).optional(),
  numericLooseScore: z.number().min(0).max(1).optional(),
  voltagePartialScore: z.number().min(0).max(1).optional(),
  matchedThreshold: z.number().min(0).max(1).optional(),
  conflictThreshold: z.number().min(0).max(1).optional(),
  candidateOnlyScore: z.number().min(0).max(1).optional(),
  componentUncertainScore: z.number().min(0).max(1).optional(),
  componentConflictScore: z.number().min(0).max(1).optional()
})

const matchingMergeSchema = z.object({
  twoProviderBonus: z.number().min(0).max(1).optional(),
  threeProviderBonus: z.number().min(0).max(1).optional()
})

const matchingConfidenceSchema = z.object({
  autoRecommendThreshold: z.number().min(0).max(1).optional(),
  reviewThreshold: z.number().min(0).max(1).optional(),
  scoreWeight: z.number().optional(),
  defaultMargin: z.number().min(0).max(1).optional(),
  maxMargin: z.number().min(0).max(1).optional(),
  marginWeight: z.number().optional(),
  baseBonus: z.number().optional(),
  conflictPenaltyPerItem: z.number().min(0).max(1).optional(),
  maxConflictPenalty: z.number().min(0).max(1).optional(),
  valueConflictPenalty: z.number().min(0).max(1).optional(),
  otherTechnicalDifferencePenalty: z.number().min(0).max(1).optional(),
  maxTechnicalConflictPenalty: z.number().min(0).max(1).optional(),
  missingPenaltyPerItem: z.number().min(0).max(1).optional(),
  maxMissingPenalty: z.number().min(0).max(1).optional(),
  uncertainPenaltyPerItem: z.number().min(0).max(1).optional(),
  maxUncertainPenalty: z.number().min(0).max(1).optional()
})

const matchingConfigSchema = z.object({
  defaultTopK: z.number().int().positive().optional(),
  maxTopK: z.number().int().positive().optional(),
  defaultRetrievalProvider: z.enum(['internal', 'knowledgebase', 'ontology', 'dual', 'multi']).optional(),
  defaultRetrievalMode: z.enum(['vector', 'graph', 'hybrid']).optional(),
  fieldWeights: fieldWeightsSchema.optional(),
  scoring: matchingScoringSchema.optional(),
  recall: matchingRecallSchema.optional(),
  fieldScoring: matchingFieldScoringSchema.optional(),
  merge: matchingMergeSchema.optional(),
  confidence: matchingConfidenceSchema.optional(),
  protocolKeywords: z.array(z.string().min(1)).optional(),
  componentKeywords: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        keywords: z.array(z.string().min(1)).min(1)
      })
    )
    .optional()
})

const matchingYamlStringSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim()
  if (!trimmed) {
    return
  }
  try {
    const result = matchingConfigSchema.safeParse(parseMatchingString(trimmed))
    if (!result.success) {
      result.error.issues.forEach((issue) =>
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue.message,
          path: issue.path
        })
      )
    }
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: getConfigParseErrorMessage(error, 'matching must be a valid YAML string')
    })
  }
})

const materialMatchingFieldWeightsSchema = z.object({
  materialNo: z.number().min(0).optional(),
  materialName: z.number().min(0).optional(),
  specification: z.number().min(0).optional(),
  aliases: z.number().min(0).optional(),
  keywords: z.number().min(0).optional(),
  category: z.number().min(0).optional(),
  unit: z.number().min(0).optional(),
  description: z.number().min(0).optional()
})

const materialMatchingRecallSchema = z.object({
  expansionMultiplier: z.number().positive().optional(),
  minCandidates: z.number().int().positive().optional(),
  knowledgebaseThresholdPadding: z.number().min(0).max(1).optional()
})

const materialMatchingMergeSchema = z.object({
  twoProviderBonus: z.number().min(0).max(1).optional(),
  threeProviderBonus: z.number().min(0).max(1).optional()
})

const materialMatchingConfidenceSchema = z.object({
  autoRecommendThreshold: z.number().min(0).max(1).optional(),
  reviewThreshold: z.number().min(0).max(1).optional()
})

const materialMatchingConfigSchema = z.object({
  defaultTopK: z.number().int().positive().optional(),
  maxTopK: z.number().int().positive().optional(),
  defaultRetrievalProvider: z.enum(['internal', 'knowledgebase', 'dual', 'multi']).optional(),
  defaultRetrievalMode: z.enum(['vector', 'graph', 'hybrid']).optional(),
  recall: materialMatchingRecallSchema.optional(),
  merge: materialMatchingMergeSchema.optional(),
  confidence: materialMatchingConfidenceSchema.optional(),
  fieldWeights: materialMatchingFieldWeightsSchema.optional()
})

const materialMatchingYamlStringSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim()
  if (!trimmed) {
    return
  }
  try {
    const result = materialMatchingConfigSchema.safeParse(parseMaterialMatchingString(trimmed))
    if (!result.success) {
      result.error.issues.forEach((issue) =>
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: issue.message,
          path: issue.path
        })
      )
    }
  } catch (error) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: getConfigParseErrorMessage(error, 'materialMatching must be a valid YAML string')
    })
  }
})

const drawingCharacteristicsConfigSchema = z.object({
  enabled: z.boolean().optional(),
  autoDispatch: z.boolean().optional(),
  ontologyResourceId: z.string().optional(),
  classificationThreshold: z.number().min(0).max(1).optional(),
  classificationMargin: z.number().min(0).max(1).optional(),
  validationThreshold: z.number().min(0).max(1).optional(),
  includeEvidenceSheet: z.boolean().optional(),
  similarity: z
    .object({
      enabled: z.boolean().optional(),
      knowledgebaseId: z.string().optional(),
      topK: z.number().int().min(1).max(50).optional(),
      minScore: z.number().min(0).max(1).optional(),
      structuredWeight: z.number().min(0).max(1).optional(),
      semanticWeight: z.number().min(0).max(1).optional(),
      needsReviewPenalty: z.number().min(0).max(1).optional()
    })
    .optional()
})

const materialOntologyConfigSchema = z.object({
  enabled: z.boolean().optional(),
  knowledgebaseId: z.string().optional(),
  embeddingProfileVersion: z.string().min(1).optional(),
  recallThreshold: z.number().min(0).max(1).optional(),
  reviewThreshold: z.number().min(0).max(1).optional(),
  identityTopK: z.number().int().min(1).max(100).optional(),
  specificationTopK: z.number().int().min(1).max(100).optional(),
  applicationTopK: z.number().int().min(1).max(100).optional()
})

export const BomDocumentIntakePluginConfigSchema = z.object({
  apiBaseUrl: z.string().optional(),
  defaultOntologyResourceId: z.string().optional(),
  timeoutMs: z.number().int().positive().optional(),
  matching: z.union([matchingConfigSchema, matchingYamlStringSchema]).optional(),
  materialMatching: z.union([materialMatchingConfigSchema, materialMatchingYamlStringSchema]).optional(),
  drawingCharacteristics: drawingCharacteristicsConfigSchema.optional(),
  materialOntology: materialOntologyConfigSchema.optional()
})

export type BomDocumentIntakePluginConfig = z.infer<typeof BomDocumentIntakePluginConfigSchema>

export const BomDocumentIntakePluginConfigFormSchema: JsonSchemaObjectType = {
  type: 'object',
  properties: {
    apiBaseUrl: {
      type: 'string',
      title: text('data-xpert API Base URL', 'data-xpert API 地址'),
      description: text(
        'Base URL of data-xpert API. Both https://host and https://host/api are accepted.',
        'data-xpert API 基础地址。支持填写 https://host 或 https://host/api。'
      ),
      'x-ui': {
        span: 2
      }
    },
    defaultOntologyResourceId: {
      type: 'string',
      title: text('Default Ontology Resource ID', '默认本体资源 ID'),
      description: text(
        'Optional business ontology resourceId used when the matching request does not provide one.',
        '匹配请求未传入 ontologyResourceId 时使用的默认业务本体资源 ID。'
      )
    },
    timeoutMs: {
      type: 'number',
      title: text('Request Timeout (ms)', '请求超时（毫秒）'),
      default: 15000,
      description: text('Timeout for ontology query requests.', '本体查询请求的超时时间。')
    },
    matching: {
      type: 'string',
      title: text('Matching Strategy', '匹配策略'),
      description: text(
        'YAML object for optional defaults and scoring parameters. Leave empty to use built-in defaults.',
        '用于覆盖默认匹配策略的 YAML 对象。留空则使用内置默认值。'
      ),
      default: DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML,
      'x-ui': {
        component: 'textarea',
        span: 2,
        inputs: {
          rows: 24
        }
      }
    },
    drawingCharacteristics: {
      type: 'object',
      title: text('Drawing Material', '图纸物料特性'),
      properties: {
        enabled: { type: 'boolean', default: true, title: text('Enabled', '启用') },
        autoDispatch: { type: 'boolean', default: true, title: text('Auto Dispatch', '自动派发') },
        ontologyResourceId: { type: 'string', title: text('Ontology Resource ID', '本体资源 ID') },
        classificationThreshold: { type: 'number', default: 0.9, title: text('Classification Threshold', '分类阈值') },
        classificationMargin: { type: 'number', default: 0.15, title: text('Classification Margin', '分类间隔阈值') },
        validationThreshold: { type: 'number', default: 0.9, title: text('Validation Threshold', '验证阈值') },
        includeEvidenceSheet: {
          type: 'boolean',
          default: true,
          title: text('Include Evidence Sheet', '包含证据索引页')
        },
        similarity: {
          type: 'object',
          title: text('Drawing Similarity', '图纸相似检索'),
          properties: {
            enabled: { type: 'boolean', default: true, title: text('Enabled', '启用') },
            knowledgebaseId: {
              type: 'string',
              title: text('Knowledgebase ID', '知识库 ID'),
              description: text(
                'Stable organization knowledgebase used for semantic drawing recall. Structured matching remains available when empty.',
                '用于图纸语义召回的组织级固定知识库。留空时仍可使用结构化匹配。'
              )
            },
            topK: { type: 'number', default: 10, title: text('Top K', '候选数量') },
            minScore: { type: 'number', default: 0.25, title: text('Minimum Score', '最低相似度') },
            structuredWeight: { type: 'number', default: 0.7, title: text('Structured Weight', '结构化权重') },
            semanticWeight: { type: 'number', default: 0.3, title: text('Semantic Weight', '语义权重') },
            needsReviewPenalty: { type: 'number', default: 0.85, title: text('Needs-review Penalty', '待审核降权') }
          }
        }
      }
    },
    materialOntology: {
      type: 'object',
      title: text('Material Ontology', '物料本体'),
      properties: {
        enabled: { type: 'boolean', default: true, title: text('Enabled', '启用') },
        knowledgebaseId: {
          type: 'string',
          title: text('Canonical Material Knowledgebase ID', '标准物料知识库 ID'),
          description: text(
            'Stable organization knowledgebase used only for rebuildable canonical material embedding views.',
            '仅用于可重建的标准物料三视图向量索引，不作为交易权威。'
          )
        },
        embeddingProfileVersion: { type: 'string', default: 'material-ontology:v2', title: text('Embedding Profile', 'Embedding 契约版本') },
        recallThreshold: { type: 'number', default: 0.55, title: text('Recall Threshold', '召回阈值') },
        reviewThreshold: { type: 'number', default: 0.7, title: text('Review Threshold', '人工审核阈值') },
        identityTopK: { type: 'number', default: 50, title: text('Identity Top K', '身份视图候选数') },
        specificationTopK: { type: 'number', default: 50, title: text('Specification Top K', '规格视图候选数') },
        applicationTopK: { type: 'number', default: 50, title: text('Application Top K', '应用视图候选数') }
      }
    }
  }
}

export function readBomDocumentIntakePluginEnvDefaults(): BomDocumentIntakePluginConfig {
  const apiBaseUrl =
    readOptionalString(process.env['DATA_XPERT_API_BASE_URL']) ??
    readOptionalString(process.env['DATA_XPERT_API_URL']) ??
    readOptionalString(process.env['DATAXPERT_API_BASE_URL'])
  const defaultOntologyResourceId =
    readOptionalString(process.env['DATA_XPERT_ONTOLOGY_RESOURCE_ID']) ??
    readOptionalString(process.env['DATA_XPERT_DEFAULT_ONTOLOGY_RESOURCE_ID'])
  const timeoutMs = readPositiveInteger(process.env['DATA_XPERT_API_TIMEOUT_MS'])
  const materialOntologyKnowledgebaseId = readOptionalString(process.env['BOM_MATERIAL_ONTOLOGY_KNOWLEDGEBASE_ID'])

  if (!apiBaseUrl && !defaultOntologyResourceId && timeoutMs === undefined && !materialOntologyKnowledgebaseId) {
    return {}
  }

  return {
    ...(apiBaseUrl ? { apiBaseUrl } : {}),
    ...(defaultOntologyResourceId ? { defaultOntologyResourceId } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(materialOntologyKnowledgebaseId ? { materialOntology: { knowledgebaseId: materialOntologyKnowledgebaseId } } : {})
  }
}

export function resolveBomDocumentIntakePluginConfig(
  pluginConfig: BomDocumentIntakePluginConfig = {},
  envConfig: BomDocumentIntakePluginConfig = readBomDocumentIntakePluginEnvDefaults()
): ResolvedBomDocumentIntakePluginConfig {
  return {
    apiBaseUrl: readOptionalString(pluginConfig.apiBaseUrl) ?? readOptionalString(envConfig.apiBaseUrl),
    defaultOntologyResourceId:
      readOptionalString(pluginConfig.defaultOntologyResourceId) ??
      readOptionalString(envConfig.defaultOntologyResourceId),
    timeoutMs: pluginConfig.timeoutMs ?? envConfig.timeoutMs ?? DEFAULT_RECALL_TIMEOUT_MS,
    matching: mergeMatchingConfig(envConfig.matching, pluginConfig.matching),
    materialMatching: mergeMaterialMatchingConfig(envConfig.materialMatching, pluginConfig.materialMatching),
    materialOntology: {
      ...DEFAULT_BOM_MATERIAL_ONTOLOGY_CONFIG,
      ...envConfig.materialOntology,
      ...pluginConfig.materialOntology,
      knowledgebaseId:
        readOptionalString(pluginConfig.materialOntology?.knowledgebaseId) ??
        readOptionalString(envConfig.materialOntology?.knowledgebaseId)
    },
    drawingCharacteristics: {
      ...DEFAULT_BOM_DRAWING_MATERIAL_CONFIG,
      ...envConfig.drawingCharacteristics,
      ...pluginConfig.drawingCharacteristics,
      similarity: {
        ...DEFAULT_BOM_DRAWING_MATERIAL_CONFIG.similarity,
        ...envConfig.drawingCharacteristics?.similarity,
        ...pluginConfig.drawingCharacteristics?.similarity,
        knowledgebaseId:
          readOptionalString(pluginConfig.drawingCharacteristics?.similarity?.knowledgebaseId) ??
          readOptionalString(envConfig.drawingCharacteristics?.similarity?.knowledgebaseId)
      },
      ontologyResourceId:
        readOptionalString(pluginConfig.drawingCharacteristics?.ontologyResourceId) ??
        readOptionalString(envConfig.drawingCharacteristics?.ontologyResourceId)
    }
  }
}

function mergeMatchingConfig(
  envConfig: BomDocumentIntakePluginConfig['matching'],
  pluginConfig: BomDocumentIntakePluginConfig['matching']
): BomDocumentIntakeMatchingConfig {
  const defaults = DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_CONFIG
  const envMatching = parseMatchingConfig(envConfig)
  const pluginMatching = parseMatchingConfig(pluginConfig)
  return {
    ...defaults,
    ...definedValues(envMatching),
    ...definedValues(pluginMatching),
    fieldWeights: {
      ...defaults.fieldWeights,
      ...envMatching?.fieldWeights,
      ...pluginMatching?.fieldWeights
    },
    scoring: {
      ...defaults.scoring,
      ...definedValues(envMatching?.scoring),
      ...definedValues(pluginMatching?.scoring)
    },
    recall: {
      ...defaults.recall,
      ...definedValues(envMatching?.recall),
      ...definedValues(pluginMatching?.recall)
    },
    fieldScoring: {
      ...defaults.fieldScoring,
      ...definedValues(envMatching?.fieldScoring),
      ...definedValues(pluginMatching?.fieldScoring)
    },
    merge: {
      ...defaults.merge,
      ...definedValues(envMatching?.merge),
      ...definedValues(pluginMatching?.merge)
    },
    confidence: {
      ...defaults.confidence,
      ...definedValues(envMatching?.confidence),
      ...definedValues(pluginMatching?.confidence)
    },
    protocolKeywords: pluginMatching?.protocolKeywords ??
      envMatching?.protocolKeywords ?? [...defaults.protocolKeywords],
    componentKeywords:
      normalizeComponentKeywords(pluginMatching?.componentKeywords) ??
      normalizeComponentKeywords(envMatching?.componentKeywords) ??
      defaults.componentKeywords.map((item) => ({
        ...item,
        keywords: [...item.keywords]
      }))
  }
}

function parseMatchingConfig(
  value: BomDocumentIntakePluginConfig['matching']
): z.infer<typeof matchingConfigSchema> | undefined {
  if (!value) {
    return undefined
  }
  if (typeof value !== 'string') {
    return value
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return undefined
  }
  return matchingConfigSchema.parse(parseMatchingString(trimmed))
}

function mergeMaterialMatchingConfig(
  envConfig: BomDocumentIntakePluginConfig['materialMatching'],
  pluginConfig: BomDocumentIntakePluginConfig['materialMatching']
): BomDocumentIntakeMaterialMatchingConfig {
  const defaults = DEFAULT_BOM_DOCUMENT_INTAKE_MATERIAL_MATCHING_CONFIG
  const envMatching = parseMaterialMatchingConfig(envConfig)
  const pluginMatching = parseMaterialMatchingConfig(pluginConfig)
  return {
    ...defaults,
    ...definedValues(envMatching),
    ...definedValues(pluginMatching),
    recall: {
      ...defaults.recall,
      ...definedValues(envMatching?.recall),
      ...definedValues(pluginMatching?.recall)
    },
    merge: {
      ...defaults.merge,
      ...definedValues(envMatching?.merge),
      ...definedValues(pluginMatching?.merge)
    },
    confidence: {
      ...defaults.confidence,
      ...definedValues(envMatching?.confidence),
      ...definedValues(pluginMatching?.confidence)
    },
    fieldWeights: {
      ...defaults.fieldWeights,
      ...envMatching?.fieldWeights,
      ...pluginMatching?.fieldWeights
    }
  }
}

function parseMaterialMatchingConfig(
  value: BomDocumentIntakePluginConfig['materialMatching']
): z.infer<typeof materialMatchingConfigSchema> | undefined {
  if (!value) {
    return undefined
  }
  if (typeof value !== 'string') {
    return value
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return undefined
  }
  return materialMatchingConfigSchema.parse(parseMaterialMatchingString(trimmed))
}

export function parseBomDocumentIntakeConfigYaml(value: string): BomDocumentIntakePluginConfig {
  const trimmed = value.trim()
  if (!trimmed) {
    return {}
  }
  try {
    return BomDocumentIntakePluginConfigSchema.parse(normalizeYamlPluginConfig(parseYaml(trimmed)))
  } catch (error) {
    throw new Error(getConfigParseErrorMessage(error, 'Invalid BOM document intake YAML config'))
  }
}

export function stringifyBomDocumentIntakeMatchingConfig(
  value: BomDocumentIntakePluginConfig['matching'] | undefined
): string {
  if (!value) {
    return DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML
  }
  if (typeof value === 'string') {
    const normalized = parseMatchingString(value)
    return stringifyYaml(normalized).trimEnd()
  }
  return stringifyYaml(value).trimEnd()
}

function parseMatchingString(value: string): z.infer<typeof matchingConfigSchema> {
  return normalizeYamlMatchingConfig(parseYaml(value))
}

function parseMaterialMatchingString(value: string): z.infer<typeof materialMatchingConfigSchema> {
  return normalizeYamlMaterialMatchingConfig(parseYaml(value))
}

function addYamlComments(yaml: string, comments: { [path: string]: string }) {
  const result: string[] = []
  let activePaths: { indent: number; path: string }[] = []

  for (const line of yaml.split('\n')) {
    const match = /^(\s*)([A-Za-z][A-Za-z0-9_]*):(?:\s|$)/.exec(line)
    if (!match) {
      result.push(line)
      continue
    }

    const indent = match[1].length
    const key = match[2]
    activePaths = activePaths.filter((entry) => entry.indent < indent)
    const parentPath = activePaths.length ? activePaths[activePaths.length - 1].path : ''
    const path = parentPath ? `${parentPath}.${key}` : key
    const comment = comments[path]
    if (comment) {
      result.push(`${match[1]}# ${comment}`)
    }
    result.push(line)
    activePaths.push({ indent, path })
  }

  return result.join('\n')
}

function normalizeYamlPluginConfig(value: unknown) {
  if (!isPlainObject(value)) {
    throw new Error('YAML config must be an object')
  }

  if (hasObjectKey(value, 'matching') || hasObjectKey(value, 'materialMatching') || hasPluginConfigKey(value)) {
    return {
      ...value,
      matching: hasObjectKey(value, 'matching') ? normalizeYamlMatchingConfig(value.matching) : undefined,
      materialMatching: hasObjectKey(value, 'materialMatching')
        ? normalizeYamlMaterialMatchingConfig(value.materialMatching)
        : undefined
    }
  }

  return {
    matching: normalizeYamlMatchingConfig(value)
  }
}

function normalizeYamlMatchingConfig(value: unknown): z.infer<typeof matchingConfigSchema> {
  if (!isPlainObject(value)) {
    throw new Error('matching must be a YAML object')
  }

  if (hasMatchingConfigKey(value)) {
    const result = matchingConfigSchema.safeParse(value)
    if (result.success) {
      return {
        ...result.data,
        fieldWeights: normalizeFieldWeightKeys(result.data.fieldWeights)
      }
    }
    throw result.error
  }

  return matchingConfigSchema.parse({
    fieldWeights: normalizeFieldWeightKeys(readFieldWeights(value))
  })
}

function normalizeYamlMaterialMatchingConfig(value: unknown): z.infer<typeof materialMatchingConfigSchema> {
  if (!isPlainObject(value)) {
    throw new Error('materialMatching must be a YAML object')
  }
  if (hasMaterialMatchingConfigKey(value)) {
    return materialMatchingConfigSchema.parse(value)
  }
  return materialMatchingConfigSchema.parse({
    fieldWeights: value
  })
}

function readFieldWeights(value: object) {
  const fieldWeights: { [key: string]: number } = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== 'number' || !Number.isFinite(entry)) {
      throw new Error(`Field weight '${key}' must be a finite number`)
    }
    fieldWeights[key] = entry
  }
  return fieldWeights
}

function normalizeFieldWeightKeys(value: { [key: string]: number } | undefined) {
  if (!value) {
    return undefined
  }
  const normalized: { [key: string]: number } = {}
  for (const [key, weight] of Object.entries(value)) {
    normalized[key] = weight
    const alias = FIELD_WEIGHT_KEY_ALIASES[key as keyof typeof FIELD_WEIGHT_KEY_ALIASES]
    if (alias && normalized[alias] === undefined) {
      normalized[alias] = weight
    }
  }
  return normalized
}

function hasPluginConfigKey(value: object) {
  return (
    hasObjectKey(value, 'apiBaseUrl') ||
    hasObjectKey(value, 'defaultOntologyResourceId') ||
    hasObjectKey(value, 'timeoutMs') ||
    hasObjectKey(value, 'drawingCharacteristics')
  )
}

function hasMatchingConfigKey(value: object) {
  return Object.keys(value).some((key) => MATCHING_CONFIG_KEYS.has(key))
}

function hasMaterialMatchingConfigKey(value: object) {
  return Object.keys(value).some((key) => MATERIAL_MATCHING_CONFIG_KEYS.has(key))
}

function hasObjectKey<T extends string>(value: object, key: T): value is object & { [K in T]: unknown } {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function isPlainObject(value: unknown): value is object {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function getConfigParseErrorMessage(error: unknown, fallback: string) {
  if (error instanceof z.ZodError) {
    return error.issues.map((issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`).join('; ')
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return fallback
}

function readOptionalString(value: string | undefined): string | undefined {
  const normalized = value?.trim()
  return normalized ? normalized : undefined
}

function readPositiveInteger(value: string | undefined): number | undefined {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : undefined
}

function definedValues<T extends Record<string, unknown>>(value: T | undefined): Partial<T> {
  if (!value) {
    return {}
  }
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>
}

function normalizeComponentKeywords(
  value: z.infer<typeof matchingConfigSchema>['componentKeywords']
): BomDocumentIntakeComponentKeywordConfig[] | undefined {
  if (!value?.length) {
    return undefined
  }
  return value
    .filter((item) => item.key && item.label && item.keywords?.length)
    .map((item) => ({
      key: item.key,
      label: item.label,
      keywords: [...item.keywords]
    }))
}

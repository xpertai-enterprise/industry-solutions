import { FEEDBACK_LEARNING_STRATEGY } from '@xpert-ai/contracts'
import type { EvolutionBaselineExporter, EvolutionCandidateBuilder, EvolutionReleaseProvider, EvolutionReplayEvaluator, EvolutionTargetDescriptor, EvolutionTargetProvider } from '@xpert-ai/contracts'
import { EvolutionTargetProviderStrategy } from '@xpert-ai/plugin-sdk'
import { Injectable } from "@nestjs/common";
import { BomEvolutionArtifactService } from "./bom-evolution-artifact.service";

const PROVIDER_VERSION = "1.0.0";
const ARTIFACT_SCHEMA_VERSION = "1.0.0";

abstract class BomEvolutionProviderBase implements EvolutionTargetProvider {
  abstract readonly descriptor: EvolutionTargetDescriptor;

  readonly baselineExporter: EvolutionBaselineExporter;
  readonly candidateBuilder: EvolutionCandidateBuilder;
  readonly replayEvaluator: EvolutionReplayEvaluator;
  readonly releaseProvider?: EvolutionReleaseProvider;

  constructor(protected readonly artifacts: BomEvolutionArtifactService) {
    this.baselineExporter = {
      exportBaseline: (request) => this.artifacts.exportBaseline(request),
      previewBaseline: (request) => this.artifacts.previewBaseline(request),
      readBaseline: (request, artifact) => this.artifacts.readBaseline(request, artifact),
    };
    this.candidateBuilder = {
      buildCandidate: (request) => this.artifacts.buildCandidate(request),
      validateCandidate: (request) => this.artifacts.validateCandidate(request),
    };
    this.replayEvaluator = {
      runReplayCase: (request) => this.artifacts.runReplayCase(request),
      evaluateResult: (request, result) =>
        this.artifacts.evaluateResult(request, result),
    };
    this.releaseProvider = {
      install: (request) => this.artifacts.install(request),
      activate: (request) => this.artifacts.activate(request),
      rollback: (request) => this.artifacts.rollback(request),
    };
  }
}

@Injectable()
@EvolutionTargetProviderStrategy("bom.feature_binding")
export class BomFeatureBindingEvolutionProvider extends BomEvolutionProviderBase {
  constructor(artifacts: BomEvolutionArtifactService) {
    super(artifacts);
  }

  override readonly descriptor = descriptor({
    targetId: "bom.feature_binding",
    targetType: "extraction_policy",
    displayName: "BOM Feature Binding",
    providerKey: "bom-lifecycle.feature-binding",
    riskLevel: "R2",
    metricSetId: "bom.feature_binding.accuracy.v1",
    candidateForm: {
      description: localized(
        "Add reviewed source aliases to an immutable Feature Binding capability artifact.",
        "按产品族和冻结模型版本新增别名、调整映射目标或优先级、停用绑定。编辑已有绑定时填写原始来源类型、字段、类别及目标特征；所有修改经过回放、审核与版本发布。",
      ),
      fields: [
        {
          key: "operation",
          label: localized("Operation", "操作"),
          type: "select",
          required: true,
          defaultValue: "add_alias",
          options: [
            { label: localized("Add alias", "添加别名"), value: "add_alias" },
            { label: localized("Retarget binding", "更改绑定目标"), value: "retarget_binding" },
            { label: localized("Change priority", "调整优先级"), value: "update_priority" },
            { label: localized("Disable binding", "停用绑定"), value: "disable_binding" },
          ],
        },
        {
          key: "sourceAttributeCodes",
          label: localized("Source attribute aliases", "来源字段别名"),
          type: "string_array",
          required: false,
          placeholder: localized("One alias per line", "每行填写一个别名"),
        },
        {
          key: "featureKey",
          label: localized("Feature key (original target when editing)", "特征标识（编辑时填写原目标）"),
          type: "string",
          required: true,
        },
        {
          key: "productFamilyId",
          label: localized("Product family ID", "产品族 ID"),
          type: "string",
          required: true,
        },
        {
          key: "superBomVersionId",
          label: localized(
            "Frozen Super BOM version ID",
            "冻结的 Super BOM 版本 ID",
          ),
          type: "string",
          required: true,
        },
        { key: "sourceAttributeCode", label: localized("Existing source field (editing only)", "原来源字段（编辑已有绑定时填写）"), type: "string" },
        { key: "sourceKind", label: localized("Source kind", "来源类型"), type: "select", defaultValue: "document_attribute", options: [
          { value: "document_attribute", label: localized("Document", "文档字段") }, { value: "drawing_characteristic", label: localized("Drawing", "图纸特征") }, { value: "excel_attribute", label: localized("Spreadsheet", "表格字段") }] },
        { key: "sourceCategoryCode", label: localized("Original source category, if any", "原来源类别（有值时须一致）"), type: "string" },
        { key: "targetFeatureKey", label: localized("New target (retargeting only)", "新目标特征（更改目标时填写）"), type: "string" },
        {
          key: "priority",
          label: localized("Priority", "优先级"),
          type: "number",
          required: true,
          defaultValue: 20,
        },
      ],
    },
    capabilities: {
      candidateBuild: true,
      replay: true,
      shadow: true,
      canary: true,
      install: true,
      rollback: true,
    },
  });
}

@Injectable()
@EvolutionTargetProviderStrategy("bom.normalization_policy")
export class BomNormalizationEvolutionProvider extends BomEvolutionProviderBase {
  constructor(artifacts: BomEvolutionArtifactService) {
    super(artifacts);
  }

  override readonly descriptor = descriptor({
    targetId: "bom.normalization_policy",
    targetType: "extraction_policy",
    displayName: "BOM Normalization Policy",
    providerKey: "bom-lifecycle.normalization",
    riskLevel: "R3",
    metricSetId: "bom.normalization.accuracy.v1",
    candidateForm: {
      description: localized(
        "Add a reviewed unit mapping to an immutable Normalization capability artifact.",
        "修改组织内标准化规则：单位映射填写来源单位、目标单位和系数；布尔别名填写别名和真假值；取值别名填写已有特征标识、别名和标准值。只填写所选操作需要的字段。取值别名回放样本须提供 featureKey、valueType，枚举再提供 optionsJson，以便按实际字段类型检查。候选需经过回放、审核与发布，历史冻结结果不变。",
      ),
      fields: [
        {
          key: "operation",
          label: localized("Operation", "操作"),
          type: "select",
          required: true,
          defaultValue: "add_unit_mapping",
          options: [
            {
              label: localized("Add unit mapping", "添加单位映射"),
              value: "add_unit_mapping",
            },
            { value: "update_unit_mapping", label: localized("Update unit mapping", "修改单位映射") },
            { value: "disable_unit_mapping", label: localized("Disable unit mapping", "停用单位映射") },
            { value: "add_boolean_alias", label: localized("Add boolean alias", "新增布尔别名") },
            { value: "update_boolean_alias", label: localized("Change boolean meaning", "修改布尔别名含义") },
            { value: "disable_boolean_alias", label: localized("Disable boolean alias", "停用布尔别名") },
            { value: "add_value_alias", label: localized("Add value alias", "新增取值别名") },
            { value: "update_value_alias", label: localized("Update value alias", "修改取值别名") },
            { value: "disable_value_alias", label: localized("Disable value alias", "停用取值别名") },
          ],
        },
        {
          key: "sourceUnit",
          label: localized("Source unit", "来源单位"),
          type: "string",
          required: false,
        },
        {
          key: "targetUnit",
          label: localized("Target unit", "目标单位"),
          type: "string",
          required: false,
        },
        {
          key: "factor",
          label: localized("Conversion factor", "换算系数"),
          type: "number",
          required: false,
        },
        { key: "alias", label: localized("Alias", "原始取值 / 别名"), type: "string" },
        { key: "booleanValue", label: localized("Boolean meaning", "布尔含义"), type: "select", options: [{ value: "true", label: localized("True", "是") }, { value: "false", label: localized("False", "否") }] },
        { key: "featureKey", label: localized("Existing feature key (value aliases)", "已有特征标识（取值别名）"), type: "string" },
        { key: "canonicalValue", label: localized("Canonical value", "标准取值") , type: "string" },
      ],
    },
    capabilities: {
      candidateBuild: true,
      replay: true,
      shadow: true,
      canary: true,
      install: true,
      rollback: true,
    },
  });
}

@Injectable()
@EvolutionTargetProviderStrategy("bom.pbom_matching_policy")
export class BomPbomMatchingEvolutionProvider extends BomEvolutionProviderBase {
  constructor(artifacts: BomEvolutionArtifactService) {
    super(artifacts);
  }

  override readonly releaseProvider = undefined;
  override readonly descriptor = descriptor({
    targetId: "bom.pbom_matching_policy",
    targetType: "routing_policy",
    displayName: "BOM PBOM Matching Policy",
    providerKey: "bom-lifecycle.pbom-matching",
    riskLevel: "R3",
    metricSetId: "bom.pbom_matching.quality.v1",
    candidateForm: {
      description: localized(
        "Build a PBOM matching policy Candidate for Golden Replay only.",
        "构建仅用于 Golden Replay 的 PBOM 匹配策略候选版本。",
      ),
      fields: [
        {
          key: "operation",
          label: localized("Operation", "操作"),
          type: "select",
          required: true,
          defaultValue: "update_threshold",
          options: [
            {
              label: localized("Update threshold", "更新阈值"),
              value: "update_threshold",
            },
          ],
        },
        {
          key: "recommendationThreshold",
          label: localized("Recommendation threshold", "推荐阈值"),
          type: "number",
          required: true,
          defaultValue: 0.88,
        },
      ],
    },
    capabilities: {
      candidateBuild: true,
      replay: true,
      shadow: false,
      canary: false,
      install: false,
      rollback: false,
    },
  });
}

@Injectable()
@EvolutionTargetProviderStrategy("bom.ocr_routing_policy")
export class BomOcrRoutingEvolutionProvider implements EvolutionTargetProvider {
  readonly descriptor = descriptor({
    targetId: "bom.ocr_routing_policy",
    targetType: "routing_policy",
    displayName: "BOM OCR Routing Policy",
    providerKey: "bom-lifecycle.ocr-routing",
    riskLevel: "R2",
    metricSetId: "bom.ocr_routing.observation.v1",
    capabilities: {
      candidateBuild: false,
      replay: false,
      shadow: false,
      canary: false,
      install: false,
      rollback: false,
    },
  });

  readonly baselineExporter: EvolutionBaselineExporter;

  constructor(artifacts: BomEvolutionArtifactService) {
    this.baselineExporter = {
      exportBaseline: (request) => artifacts.exportBaseline(request),
      previewBaseline: (request) => artifacts.previewBaseline(request),
      readBaseline: (request, artifact) => artifacts.readBaseline(request, artifact),
    };
  }
}

function descriptor(
  input: Pick<
    EvolutionTargetDescriptor,
    | "targetId"
    | "targetType"
    | "displayName"
    | "providerKey"
    | "riskLevel"
    | "metricSetId"
    | "candidateForm"
    | "capabilities"
  >,
): EvolutionTargetDescriptor {
  return {
    ...input,
    providerVersion: PROVIDER_VERSION,
    artifactSchemaVersion: ARTIFACT_SCHEMA_VERSION,
    strategies: [structuredClone(FEEDBACK_LEARNING_STRATEGY)],
    supportedScopes: ["tenant", "organization", "workspace", "project"],
    status: "active",
  };
}

export const BOM_EVOLUTION_PROVIDERS = [
  BomFeatureBindingEvolutionProvider,
  BomNormalizationEvolutionProvider,
  BomPbomMatchingEvolutionProvider,
  BomOcrRoutingEvolutionProvider,
] as const;

function localized(en_US: string, zh_Hans: string) {
  return { en_US, zh_Hans };
}

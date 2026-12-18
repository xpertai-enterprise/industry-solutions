import type { BomMaterialItem } from './entities'
import type {
  PbomUnderstandingContractSnapshot,
  PbomUnderstandingValidation
} from './pbom-understanding.types'

export function buildPbomUnderstandingPrompt(
  root: BomMaterialItem,
  rootId: string,
  clientMessageId: string,
  contract: PbomUnderstandingContractSnapshot,
  validation: PbomUnderstandingValidation
) {
  const rootName = [root.itemNumber, root.name, root.chineseDescription].filter(Boolean).join(' / ') || rootId
  return [
    '请按已选择的超级 BOM 发布版本，对这个已导入的标准 PBOM 做受约束的结构化理解。',
    `rootId: ${rootId}`,
    `对象: ${rootName}`,
    `目标超级 BOM: ${contract.target.label}`,
    '',
    '系统已先执行确定性解析；请只补充仍缺失或存在语义歧义的内容。',
    `当前缺失特征: ${validation.missingFeatureKeys.join(', ') || '无'}`,
    `当前缺失角色: ${validation.missingRoleKeys.join(', ') || '无'}`,
    '',
    '缺失特征的语义回退（没有可识别的 key=value / key:value 备注时）:',
    '1. 逐个查看当前缺失特征，对照契约中的名称、说明、类型和枚举选项，从原始物料号、产品编码、名称、中文描述、BOM 描述、成品描述以及子件层级关系中寻找证据；不要求来源中存在整理过的 remark。',
    '2. 可以识别名称/描述中的自然语言值、物料号中的独立编码片段，以及由多条子件记录共同佐证的整机属性。物料号缩写只有与契约选项直接对应，或同时被名称/描述/结构证据佐证时才可采用。',
    '3. 契约只限定允许的键和值，不能把某个契约选项本身当作来源证据；不要根据字段缺失、行缺失或单纯常识推断属性值。',
    '4. 语义推断结果统一写 source=agent、status=pending，并填写 0 到 1 的置信度；evidenceText 必须包含字段名、PBOM 行 id 或物料号和原文片段。跨行推断需列出关键行及推理关系。',
    '5. 只有证据能唯一指向一个契约值时才保存；存在多个合理值或证据不足时保持缺失，交由人工补充。',
    '',
    '约束:',
    '1. 特征键、值类型、枚举选项、结构角色键和基数只能来自随附的“超级 BOM 动态理解契约”。禁止创建契约外键。',
    '2. 只根据标准 PBOM 引用中的编号、名称、描述、备注、位号和层级证据判断；证据不足时保持缺失，不要猜测。',
    '3. 不要覆盖 Excel 原始字段；所有结果写入 BomProductProfile。所有写工具都必须填写简短 changeSummary。',
    '4. 先调用 bom_update_imported_bom_profile，只写摘要、可选长文本和模型信息，不发送属性或组件数组。',
    '5. 每个特征分别调用 bom_upsert_imported_bom_profile_basic_attribute；使用契约中的原始 feature key，并提供证据。',
    '6. 每个结构角色分别调用 bom_upsert_imported_bom_profile_component_row；sourceItemId 必须来自 PBOM 引用，roleKey 必须来自契约。',
    '7. 规则产生的派生事实必须来自契约中的版本化规则，不得在提示中自行内置业务映射。',
    '8. 所有调用必须串行。最后调用 bom_finalize_imported_bom_profile；完整性校验失败时，根据返回的缺失项补充证据充分的内容后再重试。',
    '',
    '完成顺序：画像概要 → 单特征 → 单角色映射 → 可选组件事实 → finalize。',
    `clientMessageId: ${clientMessageId}`
  ].join('\n')
}

export function buildPbomUnderstandingReference(
  root: BomMaterialItem,
  items: BomMaterialItem[],
  limit: number | undefined,
  validation?: Pick<PbomUnderstandingValidation, 'missingFeatureKeys'>
) {
  const rowLimit = Math.max(10, Math.min(limit ?? 80, 150))
  const childRows = items
    .filter((item) => item.id !== root.id)
    .slice(0, rowLimit)
    .map(summarizeMaterialItem)
  return JSON.stringify({
    root: summarizeMaterialItem(root),
    keyChildren: childRows,
    rowCountIncluded: childRows.length,
    semanticInferenceFallback: {
      enabled: Boolean(validation?.missingFeatureKeys.length),
      missingFeatureKeys: validation?.missingFeatureKeys ?? [],
      evidenceFieldPriority: [
        'itemNumber',
        'productCode',
        'name',
        'chineseDescription',
        'bomDescription',
        'finishedProductDescription',
        'bomRemark',
        'remark',
        'referenceDesignator',
        'generalCondition',
        'processRemark',
        'hierarchy-and-cross-row-corroboration'
      ],
      outputPolicy: 'Persist only uniquely evidenced contract values as source=agent and status=pending.'
    },
    sourceFieldPolicy: 'Do not overwrite source fields. Persist only evidenced facts and mappings.'
  }, null, 2)
}

export function buildPbomUnderstandingContractReference(contract: PbomUnderstandingContractSnapshot) {
  return JSON.stringify(contract, null, 2)
}

function summarizeMaterialItem(item: BomMaterialItem) {
  return {
    id: item.id,
    parentId: item.parentId,
    rootId: item.rootId,
    structureLevel: item.structureLevel,
    sortIndex: item.sortIndex,
    itemNumber: item.itemNumber,
    name: item.name,
    chineseDescription: item.chineseDescription,
    bomRemark: item.bomRemark,
    bomDescription: item.bomDescription,
    remark: item.remark,
    quantity: item.quantity,
    unit: item.unit,
    version: item.version,
    material: item.material,
    materialType: item.materialType,
    referenceDesignator: item.referenceDesignator,
    finishedProduct: item.finishedProduct,
    finishedProductDescription: item.finishedProductDescription,
    generalCondition: item.generalCondition,
    processRemark: item.processRemark,
    productCode: item.productCode
  }
}

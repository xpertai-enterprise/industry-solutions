import type { I18nObject } from '@xpert-ai/contracts'

export type DrawingMaterialLocale = 'zh-Hans' | 'en-US'

export function normalizeDrawingMaterialLocale(value?: string | null): DrawingMaterialLocale {
  const normalized = value?.trim().replace(/_/g, '-').toLowerCase()
  if (!normalized) return 'en-US'
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-Hans'
  return 'en-US'
}

export function drawingMaterialText(en_US: string, zh_Hans: string): I18nObject {
  return { en_US, zh_Hans }
}

export function localizedDrawingMaterialActionMessage(message: string): I18nObject {
  return DRAWING_MATERIAL_ACTION_MESSAGES[message] ?? drawingMaterialText(message, message)
}

export function drawingMaterialWorkspaceFileOwnerError(locale?: string | null): string {
  return normalizeDrawingMaterialLocale(locale) === 'zh-Hans'
    ? 'Workspace 文件属于其他 Agent'
    : 'Workspace file belongs to another agent'
}

const DRAWING_MATERIAL_ACTION_MESSAGES: Record<string, I18nObject> = {
  'Unsupported view': drawingMaterialText('Unsupported view', '不支持的视图'),
  'Unsupported action': drawingMaterialText('Unsupported action', '不支持的操作'),
  'Unsupported file action': drawingMaterialText('Unsupported file action', '不支持的文件操作'),
  'Drawing characteristics refreshed': drawingMaterialText(
    'Drawing characteristics refreshed',
    '图纸特性已刷新'
  ),
  'Material prices refreshed': drawingMaterialText(
    'Material prices refreshed',
    '物料价格已刷新'
  ),
  'Material price import template created': drawingMaterialText(
    'Material price import template created',
    '物料价格导入模板已生成'
  ),
  'Simulated material prices created': drawingMaterialText(
    'Simulated material prices created',
    '已创建模拟物料价格'
  ),
  'Drawing similarity search queued': drawingMaterialText(
    'Drawing similarity search queued',
    '相似图纸检索已入队'
  ),
  'Drawing library reindex queued': drawingMaterialText(
    'Drawing library reindex queued',
    '图纸库重建索引已入队'
  ),
  'Drawing batch created': drawingMaterialText('Drawing batch created', '批次已创建'),
  'Drawings added to batch': drawingMaterialText('Drawings added to batch', '图纸已添加到批次'),
  'Drawing batch changes saved': drawingMaterialText('Drawing batch changes saved', '物料库修改已保存'),
  'Drawing batch materials confirmed': drawingMaterialText(
    'Drawing batch materials confirmed',
    '物料已确认'
  ),
  'Drawing batch sealed': drawingMaterialText('Drawing batch sealed', '批次已封版'),
  'Drawing batch revision created': drawingMaterialText(
    'Drawing batch revision created',
    '批次修订已创建'
  ),
  'Drawing registry category created': drawingMaterialText(
    'Drawing registry category created',
    '物料画像类别已创建'
  ),
  'Drawing registry category updated': drawingMaterialText(
    'Drawing registry category updated',
    '物料画像类别已更新'
  ),
  'Drawing registry draft created': drawingMaterialText(
    'Drawing registry draft created',
    '物料画像草稿已创建'
  ),
  'Drawing registry draft discarded': drawingMaterialText(
    'Drawing registry draft discarded',
    '物料画像草稿已放弃'
  ),
  'Drawing registry attribute saved': drawingMaterialText(
    'Drawing registry attribute saved',
    '物料画像属性已保存'
  ),
  'Drawing registry attribute deprecated': drawingMaterialText(
    'Drawing registry attribute deprecated',
    '物料画像属性已废弃'
  ),
  'Drawing registry attribute deleted': drawingMaterialText(
    'Drawing registry attribute deleted',
    '物料画像属性已删除'
  ),
  'Drawing registry draft is valid': drawingMaterialText(
    'Drawing registry draft is valid',
    '物料画像草稿校验通过'
  ),
  'Drawing registry draft has validation errors': drawingMaterialText(
    'Drawing registry draft has validation errors',
    '物料画像草稿存在校验问题'
  ),
  'Drawing registry version published and activated': drawingMaterialText(
    'Drawing registry version published and activated',
    '物料画像版本已发布并启用'
  ),
  'Drawing registry synchronization preview created': drawingMaterialText(
    'Drawing registry synchronization preview created',
    '物料画像同步预览已创建'
  ),
  'Drawing registry synchronization applied without changing the active version': drawingMaterialText(
    'Drawing registry synchronization applied without changing the active version',
    '物料画像同步已应用，当前启用版本未改变'
  ),
  'Drawing output mapping draft saved': drawingMaterialText(
    'Drawing output mapping draft saved',
    '输出映射草稿已保存'
  ),
  'Drawing output mapping validation completed with issues': drawingMaterialText(
    'Drawing output mapping validation completed with issues',
    '输出映射校验完成，存在问题'
  ),
  'Drawing output mapping is valid': drawingMaterialText(
    'Drawing output mapping is valid',
    '输出映射校验通过'
  ),
  'Drawing output mapping activated': drawingMaterialText(
    'Drawing output mapping activated',
    '输出映射已启用'
  ),
  'Drawing extraction rerun was created': drawingMaterialText(
    'Drawing extraction rerun was created',
    '图纸识别重跑已创建'
  ),
  'Drawing extraction task queued': drawingMaterialText(
    'Drawing extraction task queued',
    '图纸识别任务已入队'
  ),
  'Drawing characteristic reviewed': drawingMaterialText(
    'Drawing characteristic reviewed',
    '图纸特性已审核'
  ),
  'Drawing characteristics batch confirmed': drawingMaterialText(
    'Drawing characteristics batch confirmed',
    '图纸特性已批量确认'
  ),
  'Select at least one characteristic to confirm': drawingMaterialText(
    'Select at least one characteristic to approve',
    '请至少选择一个待审核特性'
  ),
  'One or more characteristics were not found': drawingMaterialText(
    'One or more characteristics were not found',
    '部分所选特性不存在或已被删除，请刷新后重试'
  ),
  'Only reviewable characteristics can be batch approved': drawingMaterialText(
    'Only pending-review or validated characteristics can be batch approved',
    '只能批量通过待审核或已验证的特性'
  ),
  'Resolve all blocking review issues for the selected characteristics before confirmation': drawingMaterialText(
    'Resolve blocking issues for the selected characteristics before approval',
    '所选特性仍有待处理异常，请先在“异常”页签中解决后再批量通过审核'
  ),
  'Drawing review issue resolved': drawingMaterialText(
    'Drawing review issue resolved',
    '审核问题已解决'
  ),
  'Drawing attribute proposal reviewed': drawingMaterialText(
    'Drawing attribute proposal reviewed',
    '属性提案已审核'
  ),
  'Drawing attribute proposal merged into an existing attribute': drawingMaterialText(
    'Drawing attribute proposal merged into an existing attribute',
    '属性提案已合并到现有属性'
  ),
  'Drawing attribute proposal published as a new registry version': drawingMaterialText(
    'Drawing attribute proposal published as a new registry version',
    '属性提案已发布为新的物料画像版本'
  ),
  'Drawing registry version activated': drawingMaterialText(
    'Drawing registry version activated',
    '物料画像版本已启用'
  ),
  'Drawing registry synchronized': drawingMaterialText(
    'Drawing registry synchronized',
    '物料画像已同步'
  ),
  'Material master publication was blocked': drawingMaterialText(
    'Material master publication was blocked',
    '物料主数据发布已阻止'
  ),
  'Sealed material library snapshot published to material master': drawingMaterialText(
    'Sealed material library snapshot published to material master',
    '已将封版物料库快照发布到物料主数据'
  ),
  'Drawing material snapshot submitted for ontology standardization': drawingMaterialText(
    'Drawing material snapshot submitted for ontology standardization',
    '图纸物料快照已提交到本体标准化流程'
  ),
  'Drawing task and related plugin data deleted': drawingMaterialText(
    'Drawing task and related plugin data deleted',
    '图纸任务及相关插件数据已删除'
  ),
  'Drawing source file resolved': drawingMaterialText(
    'Drawing source file resolved',
    '图纸源文件已解析'
  ),
  'Drawing source file is missing from workspace storage': drawingMaterialText(
    'The drawing source file is missing from Workspace storage. Re-upload the original drawing to restore preview access.',
    '图纸源文件已从 Workspace 存储中缺失，无法预览。请重新上传原始图纸以恢复访问。'
  ),
  'Drawing characteristic action failed': drawingMaterialText(
    'Drawing characteristic action failed',
    '图纸特性操作失败'
  ),
  'Confirmed drawing characteristics exported': drawingMaterialText(
    'Confirmed drawing characteristics exported',
    '已导出确认后的图纸特性'
  ),
  'Material library matrix exported': drawingMaterialText(
    'Material library matrix exported',
    '已导出物料库矩阵'
  ),
  'Material price list imported': drawingMaterialText(
    'Material price list imported',
    '物料价格表已导入'
  ),
  'An identical drawing already exists in the library': drawingMaterialText(
    'An identical drawing already exists in the library',
    '图纸库中已存在完全相同的图纸'
  ),
  'CAD drawing retained as unsupported': drawingMaterialText(
    'CAD drawing retained as unsupported',
    'CAD 图纸已保留为暂不支持状态'
  ),
  'Drawing uploaded and extraction created': drawingMaterialText(
    'Drawing uploaded and extraction created',
    '图纸已上传并创建识别任务'
  ),
  'Drawing upload failed': drawingMaterialText('Drawing upload failed', '图纸上传失败')
}

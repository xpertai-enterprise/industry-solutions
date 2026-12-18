export type Locale = 'zh-Hans' | 'en-US'
const messages = {
  'zh-Hans': {
    title: '组件替代规则', subtitle: '用于采用参考 BOM 后的组件选型和变更审核，帮助确定旧组件替换成哪个物料。生成技术 BOM 时使用这份变更结果。',
    refresh: '刷新', create: '新建草稿', all: '全部', draft: '草稿', published: '已发布', retired: '已停用',
    empty: '暂无组件替代规则', select: '选择一条规则查看详情', conditions: '匹配条件', target: '目标正式物料',
    family: '产品族', sourceMaterial: '来源物料', materialClass: '物料分类', role: '组件角色', nodeType: '节点类型',
    targetMaterial: '目标物料号', targetName: '目标物料名称', priority: '优先级', autoBind: '允许自动绑定',
    versionFrom: 'Super BOM 起始版本', versionTo: 'Super BOM 结束版本', save: '保存草稿', preflight: '冲突预检',
    publish: '发布', retire: '停用', derive: '派生新草稿', cancel: '取消', confirm: '确认',
    publishTitle: '发布组件替代规则？', publishDescription: '发布后该修订不可修改，并可被通知单变更审核用于自动绑定目标物料。',
    retireTitle: '停用组件替代规则？', retireDescription: '停用后新通知单不会再使用该规则。请输入停用原因。', reason: '停用原因',
    createTitle: '新建组件替代规则草稿', editTitle: '编辑组件替代规则草稿', requiredHint: '至少选择一个来源条件；目标物料必须是有效的正式物料。',
    optionsFailed: '选项加载失败，请重新打开表单重试', unlimited: '不限', chooseFamily: '请选择产品族', priorityHint: '填写 0–1000000 的整数，数值越大优先级越高。', autoBindHint: '唯一命中有效规则时，自动确定替换目标；BOM 变更仍需审核。', conditionHint: '来源物料、物料分类、组件角色、节点类型至少选择一项。',
    preflightOk: '预检通过', preflightBlocked: '预检存在阻断', loading: '加载中…'
  },
  'en-US': {
    title: 'Component substitution policies', subtitle: 'Govern rules used to resolve replacement materials. Published revisions are immutable.',
    refresh: 'Refresh', create: 'Create draft', all: 'All', draft: 'Draft', published: 'Published', retired: 'Retired',
    empty: 'No component substitution policies', select: 'Select a policy to inspect it', conditions: 'Match conditions', target: 'Formal target material',
    family: 'Product family', sourceMaterial: 'Source material', materialClass: 'Material class', role: 'Component role', nodeType: 'Node type',
    targetMaterial: 'Target material no.', targetName: 'Target material name', priority: 'Priority', autoBind: 'Allow automatic binding',
    versionFrom: 'Super BOM version from', versionTo: 'Super BOM version to', save: 'Save draft', preflight: 'Run preflight',
    publish: 'Publish', retire: 'Retire', derive: 'Derive draft', cancel: 'Cancel', confirm: 'Confirm',
    publishTitle: 'Publish this substitution policy?', publishDescription: 'The revision becomes immutable and may be used to bind replacement materials automatically.',
    retireTitle: 'Retire this substitution policy?', retireDescription: 'New notice reviews will no longer use this policy. Provide a retirement reason.', reason: 'Retirement reason',
    createTitle: 'Create substitution-policy draft', editTitle: 'Edit substitution-policy draft', requiredHint: 'Provide at least one source condition. The target must be an active formal material.',
    optionsFailed: 'Unable to load options. Reopen the form to retry.', unlimited: 'Any', chooseFamily: 'Choose a product family', priorityHint: 'Use an integer from 0 to 1000000. Higher values take priority.', autoBindHint: 'A unique matching valid policy determines the replacement target automatically. BOM changes still require review.', conditionHint: 'Choose at least one source material, material class, component role, or node type.',
    preflightOk: 'Preflight passed', preflightBlocked: 'Preflight blocked', loading: 'Loading…'
  }
} as const
export type MessageKey = keyof typeof messages['zh-Hans']
export function normalizeLocale(locale?: string): Locale { return locale?.toLowerCase().startsWith('zh') ? 'zh-Hans' : 'en-US' }
export function createI18n(locale: Locale) { return { t: (key: MessageKey) => messages[locale][key] } }

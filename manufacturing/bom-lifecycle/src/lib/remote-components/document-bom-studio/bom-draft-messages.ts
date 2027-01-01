import { text } from '../../document-bom/contracts'

export const bomDraftMessages = {
  generateBomDraft: text('生成技术 BOM 草稿', 'Generate technical BOM draft'),
  generateBomDraftHelp: text('自动评估并生成草稿，随后进入技术 BOM。缺失信息和待编码组件随草稿保留，可继续完善。', 'Evaluate and create a technical BOM draft. Missing information and uncoded components remain available for completion.'),
  openBomDraft: text('查看技术 BOM 草稿', 'View technical BOM draft'),
  bomDraftReady: text('技术 BOM 草稿已生成', 'Technical BOM draft created'),
  bomDraftPending: text('{count} 项待完善，锁定前处理', '{count} checks to complete before locking'),
  bomDraftDetails: text('查看待完善项', 'View pending checks'),
  bomDraftReview: text('调整变更', 'Edit changes'),
  bomDraftMaterials: text('完善物料编码', 'Complete material codes'),
  bomDraftValidate: text('进入校验锁定', 'Continue to validation'),
  bomReuseReady: text('可复用参考 BOM', 'Reference BOM ready for reuse'),
  bomReuseReadyHint: text('当前产品与参考 BOM 一致。确认复用后将沿用参考版本，完成当前产品，无需另行锁定。', 'This product matches the reference BOM. Confirm reuse to complete this product with the reference revision. No separate lock is needed.'),
  bomDraftUnknown: text('参考值未登记，目标要求已保留', 'Reference value is unknown; target requirement retained'),
  bomDraftBaseline: text('原组件配置待核实', 'Original component configuration needs checking'),
  bomDraftMaterial: text('物料编码待完善', 'Material code needed'),
  bomDraftUnit: text('单位待完善', 'Unit needed'),
  bomDraftConstraints: text('规格或安装条件待完善', 'Specifications or installation details needed'),
  bomDraftUnlocated: text('要求尚未落实到 BOM 节点', 'Requirement has not been applied to a BOM node'),
  bomDraftOther: text('变更信息待完善', 'Change details need completion'),
  bomDraftCarried: text('以上事项随草稿保留；可先查看完整结构，再按需完善。', 'These checks are retained with the draft. You can inspect the full structure and complete details later.'),
}

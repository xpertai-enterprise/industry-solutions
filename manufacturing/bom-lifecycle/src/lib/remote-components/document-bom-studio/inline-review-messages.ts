import { text } from '../../document-bom/contracts'

export const inlineReviewMessages = {
  planUnchanged: text('无变更', 'No change'),
  inlineNodeComparisons: text('特征对照 · {count}', 'Feature comparisons · {count}'),
  inlineNodeComparisonDetails: text('节点特征对照', 'Node feature comparisons'),
  planUnitUnrecorded: text('（单位未登记）', '(unit not recorded)'),
  planAutomaticChange: text('待确认变更', 'Change to confirm'),
  planSavedUnitReview: text('已保存，仍需核实参考单位。', 'Saved. The reference unit still needs verification.'),
  planSavedReview: text('已保存，仍有待核实项，请查看该项的核实提示。', 'Saved. Review the remaining checks for this requirement.'),
  planSavedNoChange: text('已保存人工处理，该项保留在变更列表中。', 'Manual handling saved. The item remains in the change list.'),
  planSaved: text('已保存并重新评估。', 'Saved and re-evaluated.'),
  inlineRequirements: text('待定位要求', 'Requirements to locate'),
  inlineNodeRequirements: text('处理要求 · {count}', 'Review requirements · {count}'),
  inlineChoose: text('选择处理方式', 'Choose a decision'),
  inlinePending: text('待定位', 'Needs a target'),
  inlineSaveNode: text('保存处理并重新评估', 'Save and re-evaluate'),
  inlineSaveHint: text('保存后要求归入所选节点；未核实项继续保留。', 'The saved requirement appears at its selected node; unresolved checks remain.'),
  inlineAdjustment: text('本次调整', 'This adjustment'),
  inlineReferencePending: text('原值仍需核实', 'Reference still needs verification'),
  inlineRequirement: text('要求', 'Requirement'),
  inlineChecks: text('其他待处理项', 'Other checks'),
  inlineNoNodes: text('没有找到组件，请调整搜索条件。', 'No components found. Adjust the search.'),
  inlineSearch: text('查找物料、节点或要求', 'Find material, node or requirement'),
  inlineReviewCount: text('{count} 项要求待处理', '{count} requirements to resolve')
}

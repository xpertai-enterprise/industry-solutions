import { text } from '../../document-bom/contracts'
export const selectionMessages = {
  selectionStructureRecall: text('结构相关性与检索范围', 'Structural relevance and retrieval scope'),
  selectionStructureScanned: text('检查 {roots} 个 PBOM、{scanned} 个节点，保留 {returned} 个结构候选', 'Checked {roots} PBOMs and {scanned} nodes; retained {returned} structural candidates'),
  selectionStructureComplete: text('本次 PBOM 范围扫描完成；图证据完整性另行检查', 'PBOM scope scan complete; graph evidence is checked separately'),
  selectionStructureIncomplete: text('本次 PBOM 扫描不完整，不能排除未读到的实例', 'PBOM scan incomplete; unseen occurrences cannot be excluded'),
  selectionStructureScore: text('结构相关性 {score}/100', 'Structural relevance {score}/100'),
  selectionGraphMaterialNode: text('物料', 'Material'), selectionGraphOccurrenceNode: text('组件实例', 'Occurrence'), selectionGraphFeatureNode: text('特征', 'Feature'), selectionGraphAssemblyNode: text('装配', 'Assembly'),
  selectionStructure: text('结构判断', 'Structural decision'), selectionMaterial: text('物料判断', 'Material decision'),
  selectionExisting: text('已有正式物料可用', 'Existing material available'), selectionNewCode: text('建议申请新编码', 'New code request recommended'), selectionVerify: text('待核实', 'Needs verification'),
  selectionBasis: text('原组件、目标要求与候选', 'Original, requirements and candidates'), selectionParameter: text('参数', 'Parameter'), selectionOriginal: text('原组件', 'Original'), selectionTarget: text('目标要求', 'Requirement'), selectionCandidate: text('候选值', 'Candidate'),
  selectionCoverage: text('结构化检查 {evaluated} / {total} 条物料', 'Structurally checked {evaluated} / {total} materials'), selectionComplete: text('声明范围完整且有效', 'Declared scope complete and current'), selectionIncomplete: text('覆盖不足，不能排除全库', 'Coverage insufficient to exclude all materials'),
  selectionCandidates: text('查看全部候选与淘汰原因', 'Inspect candidates and rejection reasons'), selectionPrevious: text('上一页', 'Previous'), selectionNext: text('下一页', 'Next'),
  selectionGraph: text('关系路径与图任务状态', 'Relationships and graph publication status'), selectionRules: text('替代规则依据', 'Substitution rules'), selectionRuleConflict: text('规则冲突，不自动绑定', 'Conflicting rules; no automatic binding'),
  selectionDiagnostics: text('覆盖与待核实原因', 'Coverage and outstanding evidence'), selectionSource: text('约束来源', 'Constraint source'), selectionReadFailed: text('候选读取失败，请重试。', 'Could not load candidates. Retry.'),
  selectionLegacy: text('旧版调查记录：未证明完整目录覆盖。', 'Legacy investigation: complete catalog coverage is unproven.')
  ,selectionGraphReady: text('图来源版本已验证', 'Graph source versions verified'), selectionGraphDegraded: text('图关系降级使用', 'Graph relationships degraded'), selectionGraphUnconfigured: text('未配置图关系读取', 'Graph reading not configured'), selectionGraphBounded: text('结果有界，未覆盖全部关系', 'Bounded results; not all relationships covered')
  ,selectionGraphWarnings: text('图检索诊断', 'Graph retrieval diagnostics'), selectionIdentity: text('正式物料身份', 'Formal material identity')
}

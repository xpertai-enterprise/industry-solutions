import { isFeatureRevision } from './feature-revision-contracts'
import { featureRevisionTitle, featureRevisionDescription, revisionAffectedFeatures } from './feature-revision'
import type { EvolutionChangeBusinessDetails, I18nText } from '@xpert-ai/contracts'
import type { SuperBomModel } from '../../domain/super-bom-model'
import type { JsonValue } from '../../domain/types'
import { getSuperBomFeatures } from '../../domain/super-bom-model'
import type { LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import type { DocumentProductInput } from '../runtime/contracts'
import type { FeatureChangeRequestEntity } from './entities'

const text = (en_US: string, zh_Hans: string): I18nText => ({ en_US, zh_Hans })
const isScalar = (value: JsonValue): value is string | number | boolean =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
const displayValue = (value: JsonValue | undefined) =>
  value === undefined ? '' : isScalar(value) ? String(value) : Array.isArray(value) && value.every(isScalar) ? value.join(', ') : ''

/** Read-only explanation of the frozen proposal and candidate; not a new classification or release gate. */
export function featureChangeBusinessDetails(input: {
  request: FeatureChangeRequestEntity; baseline?: SuperBomModel; familyName: string; caseNo: string;
  product: DocumentProductInput; sources: LifecycleSourceDocumentEntity[]; adopted: number; related: number
}): EvolutionChangeBusinessDetails {
  const { request, baseline, sources } = input
  const candidate = request.candidate, proposal = request.proposal
  const key = candidate?.kind === 'new_feature' ? candidate.feature.key : candidate?.featureKey ?? proposal?.featureKey
  const resolved = baseline ? getSuperBomFeatures(baseline).find(feature => feature.key === key) : undefined
  const assignment = baseline?.featureAssignments.find(item => item.key === key)
  const previous = resolved && assignment ? { ...resolved, ...assignment, valueConstraint: assignment.valueConstraint } : resolved
  const subject = candidate?.kind === 'new_feature' ? candidate.feature.name : previous?.name ?? proposal?.label ?? key ?? ''
  const kind = candidate?.kind ?? proposal?.category
  const values = candidate?.kind === 'enum_extension' ? candidate.options.map(option => option.value).join(', ') : displayValue(proposal?.value)
  const revision = candidate && isFeatureRevision(candidate) ? candidate : proposal?.modelChange
  const title = revision ? featureRevisionTitle(revision, subject) : kind === 'new_feature' ? text(`Add feature: ${subject}`, `新增特征：${subject}`)
    : kind === 'enum_extension' ? text(`Add options to ${subject}: ${values}`, `为${subject}增加选项：${values}`)
      : subject ? text(`Feature change request: ${subject}`, `特征修改申请：${subject}`) : text('Feature change request', '特征修改申请')
  const changes: EvolutionChangeBusinessDetails['changes'] = []
  if (candidate?.kind === 'new_feature') {
    changes.push({ key: candidate.feature.key, label: candidate.feature.name,
      before: previous?.name ?? (baseline ? text('Feature is not defined', '尚未定义该特征') : undefined),
      after: text(`Add field: ${candidate.feature.name}${candidate.feature.unit ? ` (${candidate.feature.unit})` : ''}`,
        `新增字段：${candidate.feature.name}${candidate.feature.unit ? `（${candidate.feature.unit}）` : ''}`) })
  } else if (candidate?.kind === 'enum_extension') {
    const previousValues = previous?.options.flatMap(option => {
      const value = option['value'] ?? option['code']
      return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [String(value)] : []
    })
    changes.push({ key: candidate.featureKey, label: subject,
      before: previousValues ? previousValues.join(', ') || text('No existing options', '暂无已有选项') : undefined,
      after: text(`Add options: ${values}`, `新增选项：${values}`) })
  }
  if (candidate && isFeatureRevision(candidate)) {
    const before = previous && (candidate.kind === 'enum_option_retire' ? previous.options.map(option => String(option['value'] ?? option['code'])).join(', ')
      : candidate.change.field === 'valueType' ? `类型：${previous.valueType}；单位：${previous.unit ?? '无'}`
        : candidate.change.field === 'required' ? `必填：${previous.required ? '是' : '否'}`
          : candidate.change.field === 'matchPolicy' ? featureRevisionDescription({ ...candidate, kind: 'feature_assignment_update', change: { field: 'matchPolicy', matchPolicy: previous.matchPolicy } })
            : candidate.change.field === 'valueDomain' ? featureRevisionDescription({ ...candidate, kind: 'feature_definition_update', change: { field: 'valueDomain', valueDomain: previous.valueDomain ?? null } })
              : featureRevisionDescription({ ...candidate, kind: 'feature_assignment_update', change: { field: 'valueConstraint', valueConstraint: previous.valueConstraint ?? null } }))
    changes.push({ key: candidate.featureKey, label: subject, before, after: featureRevisionDescription(candidate) })
    if (baseline) changes.push({ key: 'affectedAssignments', label: text('Affected feature uses', '受影响的特征使用位置'), after: revisionAffectedFeatures(baseline, candidate).map(item => `${item.name}（${item.ownerKind}：${item.ownerRef}）`).join('、') })
  }
  const product = request.engineeringInputs?.product ?? input.product
  return {
    title, baselineLabel: text('Model version used as the basis for this change', '本次变更基于的模型版本'),
    validationHint: text('Publication checks determine whether the feature model may be published. Engineering readiness separately determines whether reference data and requirements support generating a concrete BOM. Passing publication checks does not mean a BOM is ready.',
      '模型发布检查用于判断特征模型是否满足发布要求；工程就绪单独判断参考数据和要求是否具备生成具体 BOM 的条件。模型检查通过不代表具体 BOM 已经可用。'),
    proposal: proposal?.suggestion || (proposal ? `${proposal.label}${displayValue(proposal.value) ? `: ${displayValue(proposal.value)}` : ''}` : undefined),
    rationale: proposal?.explanation,
    context: [
      { key: 'family', label: text('Product family', '所属产品族'), value: input.familyName },
      { key: 'case', label: text('Case', '案例'), value: input.caseNo },
      { key: 'line', label: text('Product line', '产品行号'), value: product.lineNo },
      { key: 'model', label: text('Product model', '产品型号'), value: product.model }
    ],
    evidence: (request.evidence ?? []).map((item, index) => {
      const source = sources.find(source => source.id === item.sourceId)
      return { key: `${item.sourceId}:${item.chunkId}:${index}`, documentName: source?.name, page: item.page,
        location: item.chunkId, quote: item.quote,
        ...(source?.knowledgebaseId && source.knowledgeDocumentId ? { document: { knowledgebaseId: source.knowledgebaseId, documentId: source.knowledgeDocumentId } } : {}) }
    }),
    changes, adoption: { subjectLabel: text('products', '产品'), adopted: input.adopted, total: input.related }
  }
}

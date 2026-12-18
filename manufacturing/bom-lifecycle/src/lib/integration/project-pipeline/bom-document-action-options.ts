import type { ProjectPipelineProviderActionDescriptor } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import { productFeaturesWorkflow, productWorkflowsForKind } from '../../assistant/prompt-workflows/document-extraction'
import type { DocumentBomKind } from '../../document-bom/contracts'
import { PRODUCT_ANALYSIS_WORKFLOW_KEY, SOURCE_SCAN_WORKFLOW_KEY } from '../../document-bom/workflow-keys'

type Options = Pick<ProjectPipelineProviderActionDescriptor, 'parameters' | 'defaults'>
const label = (s: string) => ({ en_US: s, zh_Hans: s })
export function documentWorkflowOptions(kind: DocumentBomKind, nodeKey: string): Options {
  const items = nodeKey === 'document-products' ? productWorkflowsForKind(kind)
    : nodeKey === 'product-features' ? [
      { key: PRODUCT_ANALYSIS_WORKFLOW_KEY, label: '综合特征分析', recommended: true },
      { key: productFeaturesWorkflow.name, label: '提取成品特征' }, { key: SOURCE_SCAN_WORKFLOW_KEY, label: '核对来源覆盖' }
    ] : []
  if (!items.length) return { parameters: [], defaults: {} }
  return { parameters: [{ key: 'workflowKey', type: 'choice', label: label('执行流程'),
    options: items.map(item => ({ value: item.key, label: label(item.label) })) }],
    defaults: { workflowKey: (items.find(item => item.recommended) ?? items[0]).key } }
}

export const specialistOptions: Options = {
  parameters: [
    { key: 'nodeKey', type: 'choice', label: label('专项分析'), options: [
      { value: 'product-feature-conflict', label: label('特征冲突') }, { value: 'product-feature-investigation', label: label('特征调查') }
    ] },
    ...(['featureKey', 'gapId', 'question'] as const).map((key, i) => ({ key, type: 'text' as const,
      label: label(['特征键', '需求缺口', '调查问题'][i]), minLength: 0, maxLength: [160, 36, 2000][i] }))
  ], defaults: { nodeKey: 'product-feature-conflict', featureKey: '', gapId: '', question: '' }
}

export const specialistParameters = z.object({ nodeKey: z.enum(['product-feature-conflict', 'product-feature-investigation']),
  featureKey: z.string().max(160), gapId: z.union([z.literal(''), z.string().uuid()]), question: z.string().max(2000)
}).strict().refine(p => p.nodeKey === 'product-feature-conflict' ? !!p.featureKey && !p.gapId && !p.question : !!p.featureKey !== !!p.gapId)

import { z } from 'zod/v3'
import { superBomOwnerKindSchema, type SuperBomFeature } from '../../domain/super-bom-characteristics'
import type { SuperBomModel } from '../../domain/super-bom-model'

export const featureSemanticContextSchema = z.object({
  featureKey: z.string(), meaning: z.string(),
  owner: z.object({ kind: superBomOwnerKindSchema, ref: z.string(), name: z.string(), description: z.string(),
    resolved: z.boolean(), ancestry: z.array(z.object({ ref: z.string(), name: z.string() })) }).strict(),
  contextKind: z.literal('definition_not_observation')
}).strict()

export const FEATURE_SEMANTIC_GUIDANCE = '字段名、description、owner 和 applicability 共同定义取值主体，owner=root 不代表字段名中的组件可以忽略。定义、分类继承、术语、选项及节点名称均不是来源事实，也不证明组件已安装。先核对产品行→条款适用产品→字段描述对象→值的语义。只将直接支持该对象及属性的证据提取为值；允许契约明确的单位/枚举规范化，不拼接独立字段推导完整型号，不把整机绝缘等级等值复制为组件特征，不把匹配用途当成取值继承。依据不足报告 no_result，并说明缺少的对象或语义信息。表外文字匹配仅作追溯，匹配成功不代表字段语义正确。'

/** Resolve only the assigned field owners from the frozen model, never runtime PBOM values. */
export function featureSemanticContexts(features: SuperBomFeature[], model?: SuperBomModel): z.infer<typeof featureSemanticContextSchema>[] {
  return features.map(feature => {
    const kind = feature.ownerKind, ref = feature.ownerRef
    const objectClass = kind === 'object_class' ? model?.objectClasses.find(c => c.key === ref) : undefined
    const role = kind === 'component_role' ? model?.componentRoles.find(c => c.key === ref) : undefined
    const node = kind === 'structure_node' ? model?.nodes.find(n => n.nodeKey === ref) : undefined
    const ancestry: Array<{ ref: string; name: string }> = [], seen = new Set<string>([ref])
    let parent = objectClass?.parentClassId ?? node?.parentNodeKey
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      const ancestorClass = objectClass ? model?.objectClasses.find(c => c.key === parent) : undefined
      const ancestorNode = node ? model?.nodes.find(n => n.nodeKey === parent) : undefined
      ancestry.unshift({ ref: parent, name: ancestorClass?.name ?? ancestorNode?.description ?? parent })
      parent = ancestorClass?.parentClassId ?? ancestorNode?.parentNodeKey
    }
    return {
      featureKey: feature.key, meaning: feature.description || feature.name,
      owner: { kind, ref, name: kind === 'root' ? '当前成品根对象' : objectClass?.name ?? role?.name ?? node?.description ?? ref,
        description: objectClass?.description ?? role?.description ?? node?.description ?? '',
        resolved: kind === 'root' || Boolean(objectClass || role || node), ancestry },
      contextKind: 'definition_not_observation' as const
    }
  })
}

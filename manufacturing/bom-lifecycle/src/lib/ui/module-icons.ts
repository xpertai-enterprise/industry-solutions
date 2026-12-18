import type { IconDefinition } from '@xpert-ai/contracts'

/** Shared identities for View manifests, fixed menus and middleware metadata.
 * Compile-time paths only; no external resources or theme-dependent host CSS.
 */
const palettes = {
  blue: ['#E8EFF9', '#24548C', '#4385C2'],
  teal: ['#E5F1ED', '#226553', '#459880'],
  violet: ['#EFEAF8', '#65458F', '#9170B5'],
  amber: ['#F8EFDF', '#895B20', '#BA8535'],
} as const

export interface IdentityArtwork { background: string; foreground: string; accent: string; primary: string; detail: string }
const artwork = new WeakMap<object, IdentityArtwork>()
export type ModuleIcon = ReturnType<typeof identity>
export function moduleIconArtwork(icon: ModuleIcon): IdentityArtwork {
  const value = artwork.get(icon)
  if (!value) throw new Error('unknown_module_identity')
  return value
}

function identity(alt: string, palette: keyof typeof palettes, primary: string, detail: string) {
  const [background, foreground, accent] = palettes[palette]
  const icon = {
    type: 'svg' as const,
    alt,
    value: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="24" y="24" width="208" height="208" rx="40" fill="${background}"/><g transform="translate(56 56) scale(6)" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${primary}" stroke="${foreground}"/><path d="${detail}" stroke="${accent}"/></g></svg>`,
  } satisfies IconDefinition
  artwork.set(icon, { background, foreground, accent, primary, detail })
  return icon
}

export const DOCUMENT_CENTER_ICON = identity('资料中心', 'blue', 'M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3Z', 'M7 12h10M7 16h6')
export const LIFECYCLE_FLOW_ICON = identity('全流程泳道', 'teal', 'M3 4h18v16H3ZM3 9h18M3 14h18', 'M7 6.5h5M12 11.5h6M6 16.5h7')
export const KNOWLEDGE_GOVERNANCE_ICON = identity('知识治理', 'blue', 'm3 7 9-4 9 4-9 4ZM3 12l9 4 9-4M3 17l9 4 9-4', 'M12 11v10')
export const ONTOLOGY_SYNC_ICON = identity('本体同步', 'violet', 'M3 3h6v6H3ZM15 15h6v6h-6Z', 'M13 5h6v6m0-6-5 5M11 19H5v-6m0 6 5-5')
export const SUPER_BOM_ICON = identity('超级 BOM', 'teal', 'M9 3h6v5H9ZM2 16h6v5H2ZM16 16h6v5h-6Z', 'M12 8v4M5 16v-4h14v4')
export const PBOM_LIBRARY_ICON = identity('PBOM 库', 'teal', 'M3 4h18v5H3ZM5 9v12h14V9', 'M9 13h6M9 17h6')
export const MATERIAL_PRICE_ICON = identity('物料价格', 'amber', 'M3 4h18v16H3ZM3 9h18M9 4v16', 'M13 13h4M13 17h4')
export const COMPONENT_SUBSTITUTION_ICON = identity('组件替代规则', 'violet', 'M2 3h6v6H2ZM16 15h6v6h-6Z', 'M11 6h9l-3-3m3 3-3 3M13 18H4l3-3m-3 3 3 3')
export const QUOTATION_ICON = identity('成本报价', 'amber', 'M5 2h14v20H5ZM8 5h8v4H8', 'M8 13h2m4 0h2M8 17h2m4 0h2')
export const CONTRACT_PACKAGE_ICON = identity('合同包', 'blue', 'M5 2h10l4 4v16H5ZM14 2v6h5', 'M8 12h8M8 16l2 2 5-5')
export const PRODUCTION_RELEASE_ICON = identity('报产', 'teal', 'M3 21V10l6 3V8l6 4V3h6v18Z', 'M7 17h2m3 0h2m3 0h1')
export const CONTRACT_BOM_ICON = identity('合同订单 BOM', 'blue', 'M3 2h11l4 4v7M3 2v20h6M13 2v5h5', 'M12 14h6v4h-6ZM15 18v3M11 21h8')
export const SALES_ORDER_BOM_ICON = identity('销售订单 BOM', 'amber', 'M3 3h4l2 12h11l2-8H8M10 20h1m7 0h1', 'M11 10h7M12 6V3h6v3')
export const TECHNICAL_NOTICE_BOM_ICON = identity('通知单 BOM', 'violet', 'M3 2h11l4 4v6M3 2v20h7M13 2v5h5', 'M13 15h7l-3-3m3 3-3 3M10 21h7')
export const REQUIREMENT_BASELINE_ICON = identity('需求基线', 'blue', 'M8 4H4v18h16V4h-4M8 2h8v5H8Z', 'M8 11l2 2 5-4M8 17h8')
export const TECHNICAL_NOTICE_INTERPRETATION_ICON = identity('通知单解读', 'violet', 'M4 2h10l4 4v4M4 2v20h6M13 2v5h5', 'M17 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8M20 19l3 3')
export const CASE_KNOWLEDGE_RETRIEVAL_ICON = identity('案例知识检索', 'blue', 'M3 3h7a3 3 0 0 1 3 3v5M3 3v16h6M13 6a3 3 0 0 1 3-3h5v7', 'M16 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8M19 19l3 3')
export const PBOM_CONFIGURATION_ICON = identity('PBOM 配置', 'teal', 'M4 5h16M4 12h16M4 19h16', 'M8 2v6M16 9v6M10 16v6')
export const ENGINEERING_LIFECYCLE_ICON = identity('工程 BOM', 'teal', 'M3 3h7v6H3ZM14 15h7v6h-7ZM6 9v9h8', 'm14 8 3-3 3 3M17 5v6')
export const FULFILLMENT_LIFECYCLE_ICON = identity('履约交付', 'amber', 'm3 7 9-4 9 4v13H3ZM3 7h18M12 3v7', 'M8 15l3 3 5-6')
export const CASE_COORDINATION_ICON = identity('案例协同', 'blue', 'M2 4h7v5H2ZM15 4h7v5h-7ZM8 16h8v5H8Z', 'M5 9v3h14V9M12 12v4')
export const ORCHESTRATOR_VIEW_CAPABILITIES_ICON = identity('流程工作台', 'teal', 'M3 3h18v18H3ZM3 8h18M9 8v13', 'M12 12h6M12 17h4')
export const SALES_INQUIRY_ICON = identity('销售征询', 'amber', 'M3 3h18v14H8l-5 4Z', 'M8 8h8M8 12h5')
export const CASE_OPERATIONS_ICON = identity('案例运营管理', 'blue', 'M3 3h18v18H3ZM3 8h18M9 8v13', 'M13 12h4M13 16l2 2 4-4')
export const OPERATIONS_ANALYTICS_ICON = identity('运营分析', 'blue', 'M3 3v18h18M7 16v-4M12 16V8M17 16V4', 'M6 7l5-4')

export const DOCUMENT_STUDIO_ICONS = { contract: CONTRACT_BOM_ICON, sales_order: SALES_ORDER_BOM_ICON, technical_notice: TECHNICAL_NOTICE_BOM_ICON } as const

export const DOCUMENT_INTAKE_ICON = identity('文档产品识别', 'blue', 'M4 2h10l4 4v5M4 2v20h7M13 2v5h5', 'M16 13v8m-3-3 3 3 3-3')
export const DOCUMENT_EVIDENCE_ICON = identity('文档证据提取', 'blue', 'M3 3h12v6M3 3v18h7M6 7h5M6 11h3', 'M16 11a4 4 0 1 0 0 8 4 4 0 0 0 0-8M19 18l3 3')
export const FEATURE_EVOLUTION_ICON = identity('特征模型草稿', 'violet', 'M4 3h6v5H4ZM14 3h6v5h-6ZM7 8v5h10V8M12 13v3', 'M9 21l1-4 7-7 3 3-7 7Z')

import { XpertTypeEnum } from '@xpert-ai/contracts'
import { parse as parseYaml } from 'yaml'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
  BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
  BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
  BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
  BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
  bomDocumentIntakeTemplates
} from './bom-document-intake.templates'

type TemplateDsl = {
  team: {
    name: string
    options: {
      templateKey: string
      dataXpert: {
        managedBy: string
        templateKey: string
        assistantKind: string
        businessDomain: string
        requiredPlugin: string
        requiredCapabilities: string[]
      }
      bootstrap: {
        templateKey: string
        targetApp: string
        templateType: string
      }
    }
    agentConfig: {
      stateVariables: Array<{ name: string }>
    }
  }
  nodes: Array<{
    key: string
    entity?: {
      type?: string
      provider?: string
      required?: boolean
      prompt?: string
    }
  }>
  connections: Array<{ from: string; to: string }>
}

function getTemplate(key: string) {
  const template = bomDocumentIntakeTemplates.find((item) => item.key === key)
  if (!template) throw new Error(`Missing template ${key}`)
  return template
}

function getDsl(key: string) {
  return parseYaml(getTemplate(key).dslContent ?? '') as TemplateDsl
}

function getProviders(dsl: TemplateDsl) {
  return dsl.nodes.map((node) => node.entity?.provider).filter((provider): provider is string => Boolean(provider))
}

describe('bomDocumentIntakeTemplates', () => {
  it('publishes the role-based template set plus both autonomous UI templates', () => {
    expect(bomDocumentIntakeTemplates.map((template) => template.key)).toEqual([
      BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
      BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
      BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
      BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
      BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
      BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY
    ])
    expect(bomDocumentIntakeTemplates.map((template) => template.title)).toEqual([
      '物料工程助手',
      '报价工程助手',
      '全流程报价助手',
      '主数据治理助手',
      '全自动快速报价助手',
      '全自动图纸物料标准化助手'
    ])
    expect(bomDocumentIntakeTemplates.map((template) => template.avatar?.emoji?.unified)).toEqual([
      '1F6E0-FE0F',
      '1F9EE',
      '1F4CB',
      '1F5C3-FE0F',
      '26A1',
      '1F4D0'
    ])
    expect(bomDocumentIntakeTemplates.every((template) => Boolean(template.avatar?.background))).toBe(true)
  })

  it('builds the material engineer from drawing standardization middleware without the technical-notice view', () => {
    const template = getTemplate(BOM_MATERIAL_ENGINEER_TEMPLATE_KEY)
    const dsl = getDsl(BOM_MATERIAL_ENGINEER_TEMPLATE_KEY)
    const providers = getProviders(dsl)

    expect(template).toMatchObject({
      type: XpertTypeEnum.Agent,
      title: '物料工程助手',
      targetApps: ['data-xpert'],
      targetAppMeta: {
        'data-xpert': expect.objectContaining({
          capabilities: ['bom_drawing_material', 'bom_product_profile_use']
        })
      }
    })
    expect(dsl.team.options.dataXpert).toEqual(expect.objectContaining({
      templateKey: BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
      businessDomain: 'material-engineering',
      requiredPlugin: '@xpert-ai/plugin-bom',
      requiredCapabilities: ['bom_drawing_material', 'bom_product_profile_use']
    }))
    expect(dsl.team.options.bootstrap.templateKey).toBe(BOM_MATERIAL_ENGINEER_TEMPLATE_KEY)
    expect(providers).toEqual(expect.arrayContaining([
      'BomDrawingMaterialMiddleware',
      'BomProductProfileUseMiddleware',
      'ViewImageMiddleware',
      'SandboxFile'
    ]))
    expect(providers).not.toContain('BomQuickQuotationSourceMiddleware')
    expect(providers).not.toContain('BomMaterialMasterAdminMiddleware')
    expect(providers).not.toContain('BomTechnicalNoticeMiddleware')
    expect(dsl.nodes).toHaveLength(7)
    expect(dsl.connections).toHaveLength(6)
    const prompt = dsl.nodes.find((node) => node.key === 'Agent_MaterialEngineer')?.entity?.prompt ?? ''
    expect(prompt).toContain('bom_begin_drawing_extraction')
    expect(prompt).not.toContain('bom_upsert_technical_notice_change_line')
    expect(prompt).not.toContain('bom_match_technical_notice_materials')
    expect(prompt).toContain('不得调用管理写工具')
  })

  it('builds the quotation engineer from contract intake, source extraction, and quotation middleware', () => {
    const template = getTemplate(BOM_QUOTATION_ENGINEER_TEMPLATE_KEY)
    const dsl = getDsl(BOM_QUOTATION_ENGINEER_TEMPLATE_KEY)
    const providers = getProviders(dsl)

    expect(template).toMatchObject({
      type: XpertTypeEnum.Agent,
      title: '报价工程助手',
      targetApps: ['data-xpert']
    })
    expect(dsl.team.options.dataXpert.requiredCapabilities).toEqual([
      'bom_document_intake',
      'bom-contract-product-match',
      'bom_reference_library_use',
      'bom_product_profile_use',
      'bom_quick_quotation',
      'bom_quick_quotation_source'
    ])
    expect(dsl.team.options.bootstrap.templateKey).toBe(BOM_QUOTATION_ENGINEER_TEMPLATE_KEY)
    expect(providers).toEqual(expect.arrayContaining([
      'BomDocumentIntakeMiddleware',
      'BomReferenceLibraryUseMiddleware',
      'BomProductProfileUseMiddleware',
      'BomQuickQuotationMiddleware',
      'BomQuickQuotationSourceMiddleware'
    ]))
    expect(providers).not.toContain('BomDrawingMaterialMiddleware')
    expect(providers).not.toContain('BomPbomLibraryMiddleware')
    expect(providers).not.toContain('BomMaterialOntologyGovernanceMiddleware')
    expect(dsl.nodes).toHaveLength(13)
    expect(dsl.connections).toHaveLength(12)
    const prompt = dsl.nodes.find((node) => node.key === 'Agent_QuotationEngineer')?.entity?.prompt ?? ''
    expect(prompt).toContain('bom_upsert_parsed_contract')
    expect(prompt).toContain('bom_finalize_parsed_contract')
    expect(prompt).toContain('bom_get_quick_quotation_source_extraction_context')
    expect(prompt).toContain('相似物料价格未经人工确认不得锁定')
  })

  it('extends the legacy contract-intake flow with both review and quotation workbenches', () => {
    const template = getTemplate(BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY)
    const dsl = getDsl(BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY)
    const providers = getProviders(dsl)

    expect(template).toMatchObject({
      type: XpertTypeEnum.Agent,
      title: '全流程报价助手',
      category: 'BOM',
      targetApps: ['data-xpert']
    })
    expect(dsl.team.options.dataXpert.requiredCapabilities).toEqual([
      'bom_document_intake',
      'bom-contract-product-match',
      'bom_reference_library_use',
      'bom_product_profile_use',
      'bom-review-workbench',
      'bom_quick_quotation',
      'bom_quick_quotation_source'
    ])
    expect(dsl.team.options.bootstrap.templateKey).toBe(BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY)
    expect(providers).toEqual(expect.arrayContaining([
      'BomDocumentIntakeMiddleware',
      'BomReferenceLibraryUseMiddleware',
      'BomProductProfileUseMiddleware',
      'BomReviewWorkbenchMiddleware',
      'BomQuickQuotationMiddleware',
      'BomQuickQuotationSourceMiddleware'
    ]))
    expect(providers).not.toContain('BomPbomLibraryMiddleware')
    expect(providers).not.toContain('BomReferenceLibraryAdminMiddleware')
    expect(providers).not.toContain('BomMaterialMasterAdminMiddleware')
    expect(dsl.nodes).toHaveLength(14)
    expect(dsl.connections).toHaveLength(13)
    const prompt = dsl.nodes.find((node) => node.key === 'Agent_BusinessAssistant')?.entity?.prompt ?? ''
    expect(prompt).toContain('bom_upsert_parsed_contract')
    expect(prompt).toContain('bom_compare_contract_line_with_reference_package')
    expect(prompt).toContain('bom_match_contract_products')
    expect(prompt).toContain('bom_generate_contract_pbom')
    expect(prompt).toContain('“BOM 审核台”')
    expect(prompt).toContain('“快速报价”工作台')
    expect(prompt).toContain('不得声称已经写入 ERP 或 PDM')
  })

  it('keeps BOM and material ownership in the master data assistant without other-team admin views', () => {
    const template = getTemplate(BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY)
    const dsl = getDsl(BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY)
    const providers = getProviders(dsl)

    expect(template.title).toBe('主数据治理助手')
    expect(dsl.team.options.dataXpert.requiredCapabilities).toEqual([
      'bom_reference_library_use',
      'bom_product_profile_use',
      'bom_pbom_library',
      'bom_super_bom_library',
      'bom_material_master_admin',
      'bom_material_ontology_governance'
    ])
    expect(providers).toEqual(expect.arrayContaining([
      'BomPbomLibraryMiddleware',
      'BomSuperBomLibraryMiddleware',
      'BomMaterialMasterAdminMiddleware',
      'BomMaterialOntologyGovernanceMiddleware'
    ]))
    expect(providers).not.toContain('BomDocumentIntakeMiddleware')
    expect(providers).not.toContain('BomQuickQuotationMiddleware')
    expect(providers).not.toContain('BomReferenceLibraryAdminMiddleware')
    expect(providers).not.toContain('BomProductProfileAdminMiddleware')
    expect(providers).not.toContain('BomAlgorithmConfigAdminMiddleware')
    expect(dsl.nodes).toHaveLength(14)
    expect(dsl.connections).toHaveLength(13)
    expect(dsl.team.agentConfig.stateVariables.map((item) => item.name)).not.toContain('roleName')
    const prompt = dsl.nodes.find((node) => node.key === 'Agent_BusinessAssistant')?.entity?.prompt ?? ''
    expect(prompt).toContain('当前模板只划分助手职责，不实现或推导用户角色权限')
    expect(prompt).toContain('来源记录发布为标准物料')
    expect(prompt).toContain('相似物料报价确认属于“快速报价”流程')
    expect(prompt).not.toContain('bom_create_reference_package')
    expect(prompt).not.toContain('bom_upsert_manual_product_profile')
    expect(prompt).not.toContain('算法配置视图')
  })

  it.each([
    [BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY, '全自动快速报价助手', 'autonomous-quick-quotation'],
    [BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY, '全自动图纸物料标准化助手', 'autonomous-drawing-material']
  ])('keeps %s visible and initializable from the Assistant template UI', (key, title, businessDomain) => {
    const template = getTemplate(key)
    const dsl = getDsl(key)

    expect(template).toMatchObject({
      key,
      title,
      category: 'BOM 自动化',
      type: XpertTypeEnum.Agent,
      targetApps: ['data-xpert'],
      default: false
    })
    expect(template.targetAppMeta?.['data-xpert']).toEqual(expect.objectContaining({
      types: ['business-assistant'],
      requiredPlugins: ['@xpert-ai/plugin-bom'],
      defaultConfig: expect.objectContaining({
        assistantKind: 'business-assistant',
        businessDomain,
        managedBy: 'data-xpert'
      })
    }))
    expect(dsl.team.options.templateKey).toBe(key)
    expect(dsl.team.options.dataXpert.templateKey).toBe(key)
    expect(dsl.team.options.bootstrap).toEqual({
      templateKey: key,
      targetApp: 'data-xpert',
      templateType: 'business-assistant'
    })
  })

  it('preserves the autonomous Worker middleware boundaries', () => {
    const quotationProviders = getProviders(getDsl(BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY))
    const drawingProviders = getProviders(getDsl(BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY))

    expect(quotationProviders).toEqual(expect.arrayContaining([
      'BomAutonomousQuickQuotationMiddleware',
      'BomAutonomousQuickQuotationSourceMiddleware'
    ]))
    expect(quotationProviders).not.toContain('BomQuickQuotationMiddleware')
    expect(quotationProviders).not.toContain('BomQuickQuotationSourceMiddleware')
    expect(drawingProviders).toEqual(expect.arrayContaining([
      'BomAutonomousDrawingMaterialMiddleware',
      'ContextCompressionMiddleware',
      'SandboxFile',
      'ViewImageMiddleware'
    ]))
    expect(drawingProviders).not.toContain('BomDrawingMaterialMiddleware')
  })
})

jest.mock('./lib/bom-document-intake.plugin', () => ({
  BomDocumentIntakePlugin: class BomDocumentIntakePlugin {}
}))

import plugin from './index'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
  BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
  BOM_DRAWING_MATERIAL_PROVIDER_KEY,
  BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY,
  BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_QUICK_QUOTATION_PROVIDER_KEY,
  BOM_QUICK_QUOTATION_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_VIEW_KEY
} from './lib/constants'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
  BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
  BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
  BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
  BOM_QUOTATION_ENGINEER_TEMPLATE_KEY
} from './lib/bom-document-intake.templates'

describe('bom document intake plugin metadata', () => {
  it('declares the tenant level and stable artifact namespace required by the tenant plugin', () => {
    expect(plugin.meta.level).toBe('tenant')
    expect(plugin.meta.artifactNamespace).toBe('bom')
  })

  it('registers independent BOM and drawing view providers', () => {
    expect(plugin.meta.targetAppMeta?.['data-xpert']?.runtime?.viewProviders).toEqual([
      BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
      BOM_DRAWING_MATERIAL_PROVIDER_KEY,
      BOM_QUICK_QUOTATION_PROVIDER_KEY,
      BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY
    ])
  })

  it('publishes the independent quick quotation capability and view', () => {
    const targetMeta = plugin.meta.targetAppMeta?.['data-xpert']
    expect(targetMeta?.capabilities).toContain(BOM_QUICK_QUOTATION_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_QUICK_QUOTATION_SOURCE_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_PBOM_LIBRARY_FEATURE)
    expect(targetMeta?.capabilities).toContain(BOM_SUPER_BOM_LIBRARY_FEATURE)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_PBOM_LIBRARY_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_QUICK_QUOTATION_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME)
    expect(targetMeta?.runtime?.middlewareProviders).toContain(BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME)
    expect(targetMeta?.marketplace?.contents).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'view', name: BOM_PBOM_LIBRARY_VIEW_KEY }),
      expect.objectContaining({ type: 'feature', name: BOM_PBOM_LIBRARY_FEATURE }),
      expect.objectContaining({ type: 'view', name: BOM_QUICK_QUOTATION_VIEW_KEY }),
      expect.objectContaining({ type: 'view', name: BOM_SUPER_BOM_LIBRARY_VIEW_KEY }),
      expect.objectContaining({ type: 'tool', name: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME }),
      expect.objectContaining({ type: 'tool', name: BOM_QUICK_QUOTATION_MIDDLEWARE_NAME }),
      expect.objectContaining({ type: 'tool', name: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME }),
      expect.objectContaining({ type: 'tool', name: BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME }),
      expect.objectContaining({ type: 'tool', name: BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME }),
      expect.objectContaining({ type: 'feature', name: BOM_SUPER_BOM_LIBRARY_FEATURE }),
      expect.objectContaining({ type: 'feature', name: BOM_QUICK_QUOTATION_FEATURE }),
      expect.objectContaining({ type: 'feature', name: BOM_QUICK_QUOTATION_SOURCE_FEATURE }),
      expect.objectContaining({ type: 'view', name: BOM_MATERIAL_GOVERNANCE_VIEW_KEY }),
      expect.objectContaining({ type: 'tool', name: BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME })
    ]))
    const legacyTool = targetMeta?.marketplace?.contents.find(
      (content) => content.name === BOM_QUICK_QUOTATION_MIDDLEWARE_NAME
    )
    const autonomousTool = targetMeta?.marketplace?.contents.find(
      (content) => content.name === BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME
    )
    const pbomLibraryTool = targetMeta?.marketplace?.contents.find(
      (content) => content.name === BOM_PBOM_LIBRARY_MIDDLEWARE_NAME
    )
    const autonomousDrawingTool = targetMeta?.marketplace?.contents.find(
      (content) => content.name === BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME
    )
    expect(legacyTool).not.toHaveProperty('operations')
    expect(autonomousTool?.operations).toHaveLength(19)
    expect(autonomousDrawingTool?.operations).toHaveLength(13)
    expect(autonomousDrawingTool?.operations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: 'bom_auto_drawing_material_wait_request',
        access: 'read'
      }),
      expect.objectContaining({
        name: 'bom_auto_drawing_material_get_request',
        access: 'read'
      }),
      expect.objectContaining({
        name: 'bom_auto_drawing_material_profile_excel_preview',
        access: 'read'
      }),
      expect.objectContaining({
        name: 'bom_auto_drawing_material_profile_excel_apply',
        access: 'write'
      })
    ]))
    expect(pbomLibraryTool?.operations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        name: 'bom_bind_imported_bom_to_super_bom_version',
        access: 'write'
      })
    ]))
  })

  it('publishes four role assistants and two UI-initializable autonomous assistants', () => {
    const contents = plugin.meta.targetAppMeta?.['data-xpert']?.marketplace?.contents ?? []
    const templateKeys = [
      BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
      BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
      BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
      BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
      BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
      BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY
    ]
    const templateContributions = contents.filter(
      (content) => content.type === 'assistant-template'
    )

    expect(templateContributions.map((content) => content.name)).toEqual(templateKeys)
    expect(templateContributions).toHaveLength(6)
  })

  it('publishes localized plugin and marketplace display metadata', () => {
    expect(plugin.meta.displayName).toEqual({
      en_US: 'BOM Document Intake',
      zh_Hans: 'BOM 文档接入'
    })
    expectLocalizedText(plugin.meta.description)

    const contents = plugin.meta.targetAppMeta?.['data-xpert']?.marketplace?.contents ?? []
    expect(contents).toHaveLength(47)
    for (const content of contents) {
      expectLocalizedText(content.displayName)
      expectLocalizedText(content.description)
    }

    const quotationEngineerTemplate = contents.find(
      (content) => content.name === BOM_QUOTATION_ENGINEER_TEMPLATE_KEY
    )
    expect(quotationEngineerTemplate?.displayName).toEqual({
      en_US: 'Quotation Engineer Assistant Template',
      zh_Hans: '报价工程助手模板'
    })
    const fullProcessQuotationTemplate = contents.find(
      (content) => content.name === BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY
    )
    expect(fullProcessQuotationTemplate?.displayName).toEqual({
      en_US: 'Full Process Quotation Assistant Template',
      zh_Hans: '全流程报价助手模板'
    })
  })
})

function expectLocalizedText(value: unknown) {
  expect(value).toEqual(
    expect.objectContaining({
      en_US: expect.any(String),
      zh_Hans: expect.any(String)
    })
  )
  if (!value || typeof value !== 'object') {
    throw new Error('Expected localized marketplace text')
  }
  expect(String(Reflect.get(value, 'en_US')).trim()).not.toHaveLength(0)
  expect(String(Reflect.get(value, 'zh_Hans')).trim()).not.toHaveLength(0)
}

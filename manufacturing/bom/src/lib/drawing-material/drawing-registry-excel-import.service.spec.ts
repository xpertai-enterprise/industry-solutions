import { Workbook } from 'exceljs'
import { DrawingRegistryExcelImportService } from './drawing-registry-excel-import.service'

describe('DrawingRegistryExcelImportService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

  it('previews a multi-row workbook and applies only validated drafts without publishing', async () => {
    const repository = createImportRepository()
    const baselines = new Map<string, RegistryBaseline>()
    const registry = createRegistryMock(baselines)
    const service = new DrawingRegistryExcelImportService(repository as never, registry as never)
    const buffer = await workbookWithRows(service, [
      [
        'custom_fastener',
        '自定义紧固件',
        '',
        '螺栓|紧固件',
        '0.1.0',
        'upsert',
        'nominal_diameter',
        '公称直径',
        '',
        'dimension',
        'single',
        '',
        'mm',
        'mm|cm',
        'TRUE',
        'TRUE',
        '直径|规格',
        '[]',
        '[]',
        '主视图尺寸标注',
        '查看尺寸标注'
      ],
      [
        'custom_fastener',
        '',
        '',
        '',
        '',
        'upsert',
        'material_grade',
        '材料牌号',
        '',
        'string',
        'single',
        '',
        '',
        '',
        'FALSE',
        'TRUE',
        '材质',
        '[]',
        '[]',
        '',
        ''
      ]
    ])

    const preview = await service.preview(scope, { buffer, originalname: 'profiles.xlsx' }, 'agent')
    expect(preview).toMatchObject({
      canApply: true,
      categoryCount: 1,
      rowCount: 2,
      counts: { categoriesAdded: 1, attributesAdded: 2, blockingIssues: 0 }
    })

    const applied = await service.apply(scope, preview.previewId, '批量维护紧固件画像')
    expect(applied).toMatchObject({
      status: 'validated',
      categoryCount: 1,
      appliedCount: 2,
      nextAction: expect.stringContaining('publish')
    })
    expect(registry.createCategory).toHaveBeenCalledWith(scope, expect.objectContaining({
      code: 'custom_fastener',
      name: '自定义紧固件'
    }))
    expect(registry.upsertAttribute).toHaveBeenCalledTimes(2)
    expect(registry.validateDraft).toHaveBeenCalledWith(scope, 'custom_fastener', '0.1.0')
    expect(registry.publishDraft).not.toHaveBeenCalled()
  })

  it('keeps malformed rows in preview as blocking issues and refuses to mutate', async () => {
    const repository = createImportRepository()
    const registry = createRegistryMock(new Map())
    const service = new DrawingRegistryExcelImportService(repository as never, registry as never)
    const buffer = await workbookWithRows(service, [
      [
        'Invalid Code',
        '',
        '',
        '',
        '',
        'upsert',
        'bad code',
        '',
        '',
        'money',
        'single',
        '',
        '',
        '',
        'maybe',
        'TRUE',
        '',
        '[]',
        '[]',
        '',
        ''
      ]
    ])

    const preview = await service.preview(scope, { buffer, originalname: 'invalid.xlsx' }, 'workbench')
    expect(preview.canApply).toBe(false)
    expect(preview.counts.blockingIssues).toBeGreaterThan(0)
    await expect(service.apply(scope, preview.previewId, '不应执行')).rejects.toThrow('blocking issue')
    expect(registry.createCategory).not.toHaveBeenCalled()
    expect(registry.upsertAttribute).not.toHaveBeenCalled()
  })

  it('rejects a stale preview when a Registry draft appears after preflight', async () => {
    const repository = createImportRepository()
    const baselines = new Map<string, RegistryBaseline>([
      ['motor', {
        category: { code: 'motor', name: '电机', status: 'active', activeVersion: '1.0.0' },
        version: '1.0.0',
        definitions: [{
          id: 'attribute-1',
          code: 'rated_power',
          label: '额定功率',
          valueType: 'number',
          cardinality: 'single',
          allowedUnits: ['kW'],
          required: true,
          active: true,
          aliases: [],
          rules: []
        }]
      }]
    ])
    const registry = createRegistryMock(baselines)
    const service = new DrawingRegistryExcelImportService(repository as never, registry as never)
    const buffer = await workbookWithRows(service, [[
      'motor',
      '电机',
      '',
      '',
      '1.1.0',
      'upsert',
      'rated_power',
      '额定功率',
      '',
      'number',
      'single',
      '',
      'kW',
      'kW',
      'TRUE',
      'TRUE',
      '',
      '[]',
      '[]',
      '',
      ''
    ]])
    const preview = await service.preview(scope, { buffer, originalname: 'motor.xlsx' }, 'agent')
    baselines.get('motor')!.draft = { version: '1.1.0', revision: 2 }
    baselines.get('motor')!.version = '1.1.0'

    await expect(service.apply(scope, preview.previewId, '维护电机画像')).rejects.toThrow('changed after preview')
    expect(registry.upsertAttribute).not.toHaveBeenCalled()
  })
})

type RegistryBaseline = {
  category?: {
    code: string
    name: string
    description?: string
    status: 'active' | 'inactive'
    activeVersion?: string
  }
  draft?: { version: string; revision: number }
  version?: string
  definitions: Array<Record<string, unknown> & {
    id?: string
    code: string
    active: boolean
  }>
}

function createRegistryMock(baselines: Map<string, RegistryBaseline>) {
  const registry = {
    getImportBaseline: jest.fn(async (_scope, categoryCode: string) => baselines.get(categoryCode) ?? { definitions: [] }),
    validateAttributeInput: jest.fn(),
    createCategory: jest.fn(async (_scope, input: { code: string; name: string; description?: string }) => {
      const baseline: RegistryBaseline = {
        category: {
          code: input.code,
          name: input.name,
          description: input.description,
          status: 'inactive'
        },
        draft: { version: '0.1.0', revision: 1 },
        version: '0.1.0',
        definitions: []
      }
      baselines.set(input.code, baseline)
      return { category: baseline.category, draft: baseline.draft }
    }),
    createDraft: jest.fn(async (_scope, categoryCode: string, requestedVersion?: string) => {
      const baseline = baselines.get(categoryCode)!
      baseline.draft = { version: requestedVersion ?? '1.1.0', revision: 1 }
      baseline.version = baseline.draft.version
      return baseline.draft
    }),
    upsertAttribute: jest.fn(async (
      _scope,
      categoryCode: string,
      _version: string,
      revision: number,
      attribute: Record<string, unknown> & { code: string; active: boolean }
    ) => {
      const baseline = baselines.get(categoryCode)!
      const definition = { ...attribute, id: attribute.id ?? `attribute-${attribute.code}` }
      const index = baseline.definitions.findIndex((item) => item.code === attribute.code)
      if (index >= 0) baseline.definitions[index] = definition
      else baseline.definitions.push(definition)
      baseline.draft!.revision = revision + 1
      return { definition, revision: revision + 1 }
    }),
    updateDraftClassificationHints: jest.fn(async (
      _scope,
      categoryCode: string,
      _version: string,
      revision: number,
      classificationHints: string[]
    ) => {
      const draft = baselines.get(categoryCode)!.draft! as { version: string; revision: number; classificationHints?: string[] }
      draft.classificationHints = classificationHints
      draft.revision = revision + 1
      return draft
    }),
    deprecateAttribute: jest.fn(),
    validateDraft: jest.fn(async () => ({
      valid: true,
      errors: 0,
      warnings: 0,
      issues: [],
      requiredBump: 'minor'
    })),
    publishDraft: jest.fn()
  }
  return registry
}

function createImportRepository() {
  const entities = new Map<string, Record<string, unknown>>()
  let sequence = 0
  return {
    create: jest.fn((value) => value),
    save: jest.fn(async (value: Record<string, unknown>) => {
      if (!value.id) value.id = `preview-${++sequence}`
      entities.set(String(value.id), value)
      return value
    }),
    findOne: jest.fn(async ({ where }: { where: { id: string } }) => entities.get(where.id)),
    update: jest.fn(async (
      where: { id: string; status: string },
      patch: Record<string, unknown>
    ) => {
      const entity = entities.get(where.id)
      if (!entity || entity.status !== where.status) return { affected: 0 }
      Object.assign(entity, patch)
      return { affected: 1 }
    })
  }
}

async function workbookWithRows(
  service: DrawingRegistryExcelImportService,
  rows: unknown[][]
): Promise<Buffer> {
  const template = await service.createTemplate('zh-Hans')
  const workbook = new Workbook()
  await workbook.xlsx.load(template.buffer)
  const sheet = workbook.getWorksheet('Attributes')!
  rows.forEach((row, index) => {
    sheet.getRow(index + 2).values = row
  })
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

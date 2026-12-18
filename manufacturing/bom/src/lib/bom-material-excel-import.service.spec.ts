import * as XLSX from 'xlsx'
import {
  BOM_MATERIAL_EXCEL_HEADER_DEFINITIONS,
  BomMaterialExcelImportService
} from './bom-material-excel-import.service'
import { BomMaterialItem } from './entities'

describe('BomMaterialExcelImportService', () => {
  const scope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    userId: 'user-1'
  }

  it('detects the header row and builds a preview tree by structure level', async () => {
    const repository = {
      find: jest.fn(async () => [])
    }
    const service = new BomMaterialExcelImportService(repository as any)

    const preview = await service.preview(
      workbookFile([
        ['导出信息', 'BOM'],
        ['结构级别', '编号', '名称', '数量', '单位'],
        ['0', 'ROOT', '总装', '1', '个'],
        ['1', 'CHILD', '子件', '2', '个']
      ]),
      scope
    )

    expect(preview.canCommit).toBe(true)
    expect(preview.rowCount).toBe(2)
    expect(preview.root?.itemNumber).toBe('ROOT')
    expect(preview.root?.children[0]).toEqual(expect.objectContaining({ itemNumber: 'CHILD', structureLevel: 1 }))
  })

  it('repairs UTF-8 Standard PBOM upload names decoded as Latin-1', async () => {
    const { repository, txRepository } = createTransactionalRepository()
    const service = new BomMaterialExcelImportService(repository as any)
    const fileName = '标准PBOM导入-S51内机-CU-3引线.xlsx'
    const file = workbookFile([
      ['结构级别', '编号'],
      ['0', 'ROOT']
    ])
    file.originalname = Buffer.from(fileName, 'utf8').toString('latin1')

    const preview = await service.preview(file, scope)
    await service.commit(file, scope)

    expect(preview.fileName).toBe(fileName)
    expect(txRepository.create).toHaveBeenCalledWith(expect.objectContaining({ sourceFileName: fileName }))
  })

  it('creates a localized, directly importable Standard PBOM template', () => {
    const service = new BomMaterialExcelImportService({} as any)

    const created = service.createTemplate('zh-Hans')
    const workbook = XLSX.read(created.buffer, { type: 'buffer' })
    const dataRows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets['标准PBOM'], {
      header: 1,
      raw: false
    })

    expect(created.fileName).toBe('标准PBOM导入模板.xlsx')
    expect(workbook.SheetNames).toEqual(['标准PBOM', '填写说明'])
    expect(dataRows[0]).toEqual(expect.arrayContaining(['结构级别', '编号', '名称', '中文描述', '数量', '单位']))
  })

  it('maps all Chinese headers and duplicate quantity columns by occurrence', async () => {
    expect(BOM_MATERIAL_EXCEL_HEADER_DEFINITIONS).toHaveLength(99)

    const { repository, txRepository } = createTransactionalRepository()
    const service = new BomMaterialExcelImportService(repository as any)
    const headers = BOM_MATERIAL_EXCEL_HEADER_DEFINITIONS.map((item) => item.header)
    const values = headers.map((header, index) => `${header}-${index}`)
    values[0] = '0'
    values[1] = 'ROOT'
    values[4] = 'first-quantity'
    values[63] = 'second-quantity'

    const result = await service.commit(workbookFile([headers, values]), scope)

    expect(result.insertedCount).toBe(1)
    expect(txRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        itemNumber: 'ROOT',
        quantity: 'first-quantity',
        bomQuantity: 'second-quantity',
        assistantId: 'assistant-1',
        importedById: 'user-1'
      })
    )
  })

  it('rejects a preview with more than one root node', async () => {
    const repository = {
      find: jest.fn(async () => [])
    }
    const service = new BomMaterialExcelImportService(repository as any)

    const preview = await service.preview(
      workbookFile([
        ['结构级别', '编号'],
        ['0', 'ROOT-1'],
        ['0', 'ROOT-2']
      ]),
      scope
    )

    expect(preview.canCommit).toBe(false)
    expect(preview.errors.join('\n')).toContain('只能包含一棵 BOM 树')
  })

  it('detects duplicates and replaces the old tree on commit', async () => {
    const duplicateRoot = { id: 'old-root', itemNumber: 'ROOT', version: 'A' }
    const { repository, txRepository } = createTransactionalRepository()
    repository.find
      .mockResolvedValueOnce([duplicateRoot])
      .mockResolvedValueOnce([{ id: 'old-root' }, { id: 'old-child' }])
    txRepository.find
      .mockResolvedValueOnce([duplicateRoot])
      .mockResolvedValueOnce([{ id: 'old-root' }, { id: 'old-child' }])
    const service = new BomMaterialExcelImportService(repository as any)
    const file = workbookFile([
      ['结构级别', '编号', '版本'],
      ['0', 'ROOT', 'A'],
      ['1', 'NEW-CHILD', 'A']
    ])

    const preview = await service.preview(file, scope)
    const result = await service.commit(file, scope)

    expect(preview.duplicate.exists).toBe(true)
    expect(preview.duplicate.replacedItemCount).toBe(2)
    expect(txRepository.delete).toHaveBeenCalledTimes(1)
    expect(result.replacedCount).toBe(2)
    expect(result.insertedCount).toBe(2)
  })
})

function workbookFile(rows: unknown[][]) {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'BOM')
  return {
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    originalname: 'bom.xlsx',
    mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  }
}

function createTransactionalRepository() {
  let nextId = 1
  const txRepository = {
    create: jest.fn((input: Partial<BomMaterialItem>) => ({ ...input })),
    save: jest.fn(async (input: Partial<BomMaterialItem>) => ({
      ...input,
      id: input.id ?? `item-${nextId++}`
    })),
    find: jest.fn(async () => []),
    delete: jest.fn(async () => ({ affected: 0 }))
  }
  const repository = {
    find: jest.fn(async () => []),
    manager: {
      transaction: jest.fn(async (callback: (manager: { getRepository: () => typeof txRepository }) => unknown) =>
        callback({ getRepository: () => txRepository })
      )
    }
  }
  return { repository, txRepository }
}

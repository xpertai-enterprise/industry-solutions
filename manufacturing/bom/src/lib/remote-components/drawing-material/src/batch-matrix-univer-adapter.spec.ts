import {
  CHARACTERISTIC_COLUMN_OFFSET,
  createBatchWorkbookModel,
  createDraft,
  draftKey,
  draftsToChanges,
  DRAWINGS_COLUMN,
  MATERIAL_KEY_COLUMN,
  MATERIAL_NUMBER_COLUMN,
  partitionKey,
  resolveCellBinding,
  sheetIdForPartition,
  sheetIdForSubject
} from './batch-matrix-univer-adapter'
import type { BatchMatrix } from './batch-matrix-types'

describe('batch matrix Univer adapter', () => {
  it('creates stable partition sheets with a hidden material key and dynamic attribute columns', () => {
    const matrix = createMatrix()
    const selected = matrix.selectedPartition!
    const loaded = new Map([[partitionKey(selected), matrix]])
    const model = createBatchWorkbookModel(matrix, loaded, 'zh-Hans', {
      materialNo: '物料号', drawings: '所属图纸', structure: '物料结构', materialSubject: '物料主体', state: '状态', issues: '问题', loading: '首次打开时加载…'
    })
    const sheetId = sheetIdForPartition(selected)
    const worksheet = model.workbook.sheets[sheetId]!

    expect(model.workbook.sheetOrder).toEqual([
      'bom-ring-1.0.0',
      'bom-valve-2.0.0'
    ])
    expect(worksheet.columnData?.[MATERIAL_KEY_COLUMN]).toMatchObject({ hd: 1 })
    expect(worksheet.cellData?.[0]?.[MATERIAL_NUMBER_COLUMN]?.v).toBe('物料号')
    expect(worksheet.cellData?.[0]?.[CHARACTERISTIC_COLUMN_OFFSET]?.v).toBe('物料主体 · Hardness * · HRA')
    expect(worksheet.cellData?.[1]?.[MATERIAL_KEY_COLUMN]?.v).toBe('material:M-100')
    expect(worksheet.cellData?.[1]?.[MATERIAL_NUMBER_COLUMN]).toMatchObject({ v: 'M-100', s: 'editableLink' })
    expect(worksheet.cellData?.[1]?.[DRAWINGS_COLUMN]).toMatchObject({ v: '↗ A.pdf', s: 'link' })
    expect(worksheet.freeze).toEqual({ startRow: 1, startColumn: 6, xSplit: 6, ySplit: 1 })
    expect(model.workbook.sheets['bom-valve-2.0.0']?.cellData?.[0]?.[0]?.v).toBe('首次打开时加载…')
  })

  it('resolves business cells by the hidden key after row movement and removes baseline drafts', () => {
    const matrix = createMatrix()
    const selected = matrix.selectedPartition!
    const model = createBatchWorkbookModel(matrix, new Map([[partitionKey(selected), matrix]]), 'en-US', {
      materialNo: 'Material no.', drawings: 'Drawings', structure: 'Material structure', materialSubject: 'Material subject', state: 'Status', issues: 'Problems', loading: 'Load on first open…'
    })
    const sheetId = sheetIdForPartition(selected)
    const binding = model.bindings.get(sheetId)!
    const resolved = resolveCellBinding(binding, 'material:M-100', CHARACTERISTIC_COLUMN_OFFSET)!

    expect(resolved.cellKey).toBe('hardness')
    expect(resolved.cell?.attributeCode).toBe('hardness')
    expect(createDraft(sheetId, resolved.row, resolved.cellKey, '40', resolved.cell)).toBeUndefined()
    const draft = createDraft(sheetId, resolved.row, resolved.cellKey, '42.5', resolved.cell)!
    expect(draftKey(sheetId, draft.materialKey, draft.cellKey)).toContain('hardness')
    expect(draftsToChanges([draft])).toEqual([expect.objectContaining({
      kind: 'characteristic',
      materialKey: 'material:M-100',
      attributeCode: 'hardness',
      displayValue: '42.5',
      expectedRevision: 3
    })])
  })

  it('materializes repeated component subjects as independent editable sheets', () => {
    const matrix = createMatrix()
    matrix.columns.push({
      cellKey: 'sleeve[1]::sleeve.diameter', attributeCode: 'sleeve.diameter', label: 'Sleeve diameter',
      subjectKey: 'sleeve[1]', subjectType: 'component', componentType: 'sleeve', componentOrdinal: 1,
      componentPath: 'sleeve[1]', valueType: 'dimension', unit: 'mm', allowedUnits: ['mm'], enumValues: [], required: false
    })
    matrix.rows[0].subjects.push({
      subjectKey: 'sleeve[1]', subjectType: 'component', componentType: 'sleeve', componentOrdinal: 1,
      label: 'sleeve[1]', propertyCount: 1, conflictCount: 0, missingRequiredCount: 0
    })
    matrix.rows[0].cells['sleeve[1]::sleeve.diameter'] = {
      cellKey: 'sleeve[1]::sleeve.diameter', attributeCode: 'sleeve.diameter', attributeLabel: 'Sleeve diameter',
      subjectKey: 'sleeve[1]', subjectType: 'component', componentType: 'sleeve', componentOrdinal: 1,
      componentPath: 'sleeve[1]', displayValue: '3.2 mm', unit: 'mm', status: 'validated',
      required: false, valueType: 'dimension', candidates: []
    }
    const selected = matrix.selectedPartition!
    const model = createBatchWorkbookModel(matrix, new Map([[partitionKey(selected), matrix]]), 'en-US', {
      materialNo: 'Material no.', drawings: 'Drawings', structure: 'Material structure', materialSubject: 'Material subject',
      state: 'Status', issues: 'Problems', loading: 'Loading…'
    })
    const componentSheetId = sheetIdForSubject(selected, 'sleeve[1]')

    expect(model.workbook.sheetOrder).toContain(componentSheetId)
    expect(model.workbook.sheets[componentSheetId]?.name).toContain('sleeve[1]')
    expect(model.bindings.get(componentSheetId)?.columns.map((column) => column.cellKey)).toEqual([
      'sleeve[1]::sleeve.diameter'
    ])
    expect(model.workbook.sheets[componentSheetId]?.cellData?.[1]?.[CHARACTERISTIC_COLUMN_OFFSET]?.v).toBe('3.2 mm')
  })

  it('deduplicates material-number updates when the same row appears in multiple sheets', () => {
    const matrix = createMatrix()
    const row = matrix.rows[0]
    const first = createDraft('sheet-a', row, 'materialNo', 'M-101')!
    const second = createDraft('sheet-b', row, 'materialNo', 'M-101')!

    expect(draftsToChanges([first, second])).toEqual([
      { kind: 'material_no', itemId: 'item-1', materialNo: 'M-101' }
    ])
  })

  it('materializes a 500-row by 150-attribute sheet without losing business-key bindings', () => {
    const matrix = createLargeMatrix(500, 150)
    const selected = matrix.selectedPartition!
    const startedAt = Date.now()
    const model = createBatchWorkbookModel(matrix, new Map([[partitionKey(selected), matrix]]), 'en-US', {
      materialNo: 'Material no.', drawings: 'Drawings', structure: 'Material structure', materialSubject: 'Material subject', state: 'Status', issues: 'Problems', loading: 'Loading…'
    })
    const elapsed = Date.now() - startedAt
    const sheetId = sheetIdForPartition(selected)
    const worksheet = model.workbook.sheets[sheetId]!

    expect(worksheet.rowCount).toBe(501)
    expect(worksheet.columnCount).toBe(156)
    expect(worksheet.cellData?.[500]?.[MATERIAL_KEY_COLUMN]?.v).toBe('material:M-499')
    expect(model.bindings.get(sheetId)?.rowsByMaterialKey.size).toBe(500)
    expect(elapsed).toBeLessThan(5_000)
  })
})

function createMatrix(): BatchMatrix {
  return {
    batch: {
      id: 'batch-1', name: 'Quote batch', status: 'review', revision: 4,
      batchRevision: 1, documentCount: 1
    },
    partitions: [
      { categoryCode: 'ring', registryVersion: '1.0.0', rowCount: 1 },
      { categoryCode: 'valve', registryVersion: '2.0.0', rowCount: 2 }
    ],
    selectedPartition: { categoryCode: 'ring', registryVersion: '1.0.0' },
    columns: [{
      cellKey: 'hardness', attributeCode: 'hardness', label: 'Hardness', subjectKey: 'root', subjectType: 'material', valueType: 'number',
      unit: 'HRA', allowedUnits: ['HRA', 'HRB'], enumValues: [], required: true
    }],
    rows: [{
      materialKey: 'material:M-100', materialNo: 'M-100', categoryCode: 'ring', registryVersion: '1.0.0',
      sourceDocuments: [{ itemId: 'item-1', documentId: 'document-1', runId: 'run-1', fileName: 'A.pdf', runStatus: 'validated' }],
      issueCount: 0, conflictCount: 0, status: 'review',
      subjects: [{ subjectKey: 'root', subjectType: 'material', label: 'root', propertyCount: 1, conflictCount: 0, missingRequiredCount: 0 }],
      cells: {
        hardness: {
          id: 'cell-1', cellKey: 'hardness', attributeCode: 'hardness', attributeLabel: 'Hardness', subjectKey: 'root', subjectType: 'material',
          displayValue: '40', unit: 'HRA', status: 'validated', confidence: 0.91, revision: 3,
          required: true, valueType: 'number', candidates: []
        }
      }
    }],
    summary: {
      processingCount: 0, conflictCount: 0, missingRequiredCount: 0,
      unconfirmedCount: 1, openIssueCount: 0, canSeal: false
    }
  }
}

function createLargeMatrix(rowCount: number, columnCount: number): BatchMatrix {
  const columns = Array.from({ length: columnCount }, (_, index) => ({
    cellKey: `attribute_${index}`,
    attributeCode: `attribute_${index}`,
    label: `Attribute ${index}`,
    subjectKey: 'root',
    subjectType: 'material' as const,
    valueType: 'string' as const,
    allowedUnits: [],
    enumValues: [],
    required: index < 10
  }))
  return {
    batch: { id: 'batch-large', name: 'Large batch', status: 'review', revision: 1, batchRevision: 1, documentCount: rowCount },
    partitions: [{ categoryCode: 'large', registryVersion: '1.0.0', rowCount }],
    selectedPartition: { categoryCode: 'large', registryVersion: '1.0.0' },
    columns,
    rows: Array.from({ length: rowCount }, (_, rowIndex) => ({
      materialKey: `material:M-${rowIndex}`,
      materialNo: `M-${rowIndex}`,
      categoryCode: 'large',
      registryVersion: '1.0.0',
      sourceDocuments: [{ itemId: `item-${rowIndex}`, documentId: `document-${rowIndex}`, runId: `run-${rowIndex}`, fileName: `${rowIndex}.pdf`, runStatus: 'validated' }],
      issueCount: 0,
      conflictCount: 0,
      status: 'review' as const,
      subjects: [{ subjectKey: 'root', subjectType: 'material' as const, label: 'root', propertyCount: columnCount, conflictCount: 0, missingRequiredCount: 0 }],
      cells: Object.fromEntries(columns.map((column, columnIndex) => [column.cellKey, {
        id: `cell-${rowIndex}-${columnIndex}`,
        cellKey: column.cellKey,
        attributeCode: column.attributeCode,
        attributeLabel: column.label,
        subjectKey: 'root',
        subjectType: 'material' as const,
        displayValue: `${rowIndex}-${columnIndex}`,
        status: 'validated' as const,
        revision: 1,
        required: column.required,
        valueType: 'string' as const,
        candidates: []
      }]))
    })),
    summary: { processingCount: 0, conflictCount: 0, missingRequiredCount: 0, unconfirmedCount: rowCount, openIssueCount: 0, canSeal: false }
  }
}

import type { DrawingMaterialCategoryCode } from '../drawing-material.types'

export interface DrawingSampleGroundTruth {
  fileKey: string
  expectedCategory: DrawingMaterialCategoryCode
  expected: {
    materialNo: string
    drawingRevision: string
    criticalCharacteristics: { [attributeCode: string]: string | number | boolean }
  }
  evidenceRequired: true
}

/**
 * 脱敏回归真值：只保留技术字段，不包含工厂、负责人、创建时间等外部业务上下文。
 * 原始 PDF 不复制到仓库，测试环境按 fileKey 从受控样例目录解析。
 */
export const DRAWING_SAMPLE_GROUND_TRUTH: DrawingSampleGroundTruth[] = [
  ring('6HR0170042300007', 'D5', {
    has_hole: true,
    inner_diameter: 22,
    outer_diameter: 50,
    secondary_outer_diameter: 41,
    has_rib: false,
    total_height: 12,
    secondary_height: 3.6,
    hardness: '40±3',
    material: '氯丁',
    color: '黑色'
  }),
  ring('6HR0170200104A', 'C3', {
    has_hole: true,
    inner_diameter: 22,
    outer_diameter: 43,
    has_rib: true,
    total_height: 11.5,
    hardness: '40±3',
    material: '氯丁',
    color: '黑色'
  }),
  ring('828060050000', 'B3', {
    has_hole: true,
    inner_diameter: 22.2,
    outer_diameter: 42,
    has_rib: true,
    total_height: 12,
    hardness: '38±3',
    material: '硅胶',
    color: '黑色'
  }),
  lead('551060047700', 'G2', 'UL1430 22AWG', 338, '1红3黑4白5黄6蓝'),
  lead('551060048100', 'A1', 'UL1430 22AWG', 360, '1红3黑4白5黄6蓝'),
  lead('551060064700', 'C2', 'UL1430 22AWG', 195, '1红3黑4白5黄6蓝'),
  lead('551060200000', 'D3', 'UL1430 22AWG', 943, '2蓝3黄4白5黑8红'),
  lead('551060342300', 'A2', 'UL1430 22AWG', 275, '1白2橙3棕4蓝7红'),
  lead('551060380600', 'B2', 'UL1430 22AWG', 342, '1红3黑4白5黄6蓝')
]

function ring(
  materialNo: string,
  drawingRevision: string,
  criticalCharacteristics: DrawingSampleGroundTruth['expected']['criticalCharacteristics']
): DrawingSampleGroundTruth {
  return {
    fileKey: `${materialNo}.pdf`,
    expectedCategory: 'shock_absorbing_ring',
    expected: { materialNo, drawingRevision, criticalCharacteristics },
    evidenceRequired: true
  }
}

function lead(
  materialNo: string,
  drawingRevision: string,
  specification: string,
  totalLength: number,
  wiringSequence: string
): DrawingSampleGroundTruth {
  return {
    fileKey: `${materialNo}.pdf`,
    expectedCategory: 'lead_wire_assembly',
    expected: {
      materialNo,
      drawingRevision,
      criticalCharacteristics: {
        'wire.specification': specification,
        'wire.total_length': totalLength,
        wiring_sequence: wiringSequence
      }
    },
    evidenceRequired: true
  }
}

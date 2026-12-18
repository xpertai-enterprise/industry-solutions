import { BomMaterialItem } from './entities'
import {
  buildPbomUnderstandingPrompt,
  buildPbomUnderstandingReference
} from './pbom-understanding-prompt'
import type {
  PbomUnderstandingContractSnapshot,
  PbomUnderstandingValidation
} from './pbom-understanding.types'

function contract(): PbomUnderstandingContractSnapshot {
  return {
    target: {
      familyId: 'family-1',
      familyCode: 'generic-product',
      familyName: 'Generic product',
      versionId: 'version-1',
      version: '1.0.0',
      label: 'generic-product / Generic product / 1.0.0'
    },
    features: [{
      key: 'product_series',
      name: 'Product series',
      description: 'Series encoded in the product or material identity.',
      valueType: 'enum',
      required: true,
      matchPolicy: {
        mode: 'exact',
        requiredForMatch: true,
        weight: 1,
        missingPolicy: 'block'
      },
      options: [{ code: 'series_70', label: 'Series 70', value: 'S70' }]
    }],
    featureBindings: [],
    roles: [],
    rules: [],
    createdAt: '2026-07-23T00:00:00.000Z'
  }
}

function validation(): PbomUnderstandingValidation {
  return {
    complete: false,
    requiredFeatureCount: 1,
    matchedFeatureCount: 0,
    requiredRoleCount: 0,
    matchedRoleCount: 0,
    missingFeatureKeys: ['product_series'],
    missingRoleKeys: [],
    invalidFeatureKeys: [],
    invalidRoleKeys: [],
    ambiguousRoleKeys: [],
    missingSourceItemIds: [],
    checkedAt: '2026-07-23T00:00:00.000Z'
  }
}

describe('PBOM understanding Agent prompt', () => {
  it('requests reviewed semantic inference from raw PBOM identity fields when annotations are absent', () => {
    const root = Object.assign(new BomMaterialItem(), {
      id: 'root-row',
      rootId: 'root-row',
      structureLevel: 0,
      itemNumber: 'ASSEMBLY-001',
      name: '成品总装'
    })
    const prompt = buildPbomUnderstandingPrompt(
      root,
      root.id,
      'message-1',
      contract(),
      validation()
    )

    expect(prompt).toContain('没有可识别的 key=value / key:value 备注时')
    expect(prompt).toContain('物料号、产品编码、名称、中文描述、BOM 描述、成品描述')
    expect(prompt).toContain('不要求来源中存在整理过的 remark')
    expect(prompt).toContain('source=agent、status=pending')
    expect(prompt).toContain('PBOM 行 id 或物料号和原文片段')
    expect(prompt).toContain('存在多个合理值或证据不足时保持缺失')
  })

  it('includes raw item fields and missing keys in the semantic fallback reference', () => {
    const root = Object.assign(new BomMaterialItem(), {
      id: 'root-row',
      rootId: 'root-row',
      structureLevel: 0,
      itemNumber: 'ASSEMBLY-001',
      name: '成品总装'
    })
    const child = Object.assign(new BomMaterialItem(), {
      id: 'child-row',
      rootId: 'root-row',
      parentId: 'root-row',
      structureLevel: 1,
      itemNumber: '8JD5883601500',
      name: 'S70系列接线端子D',
      chineseDescription: 'S70 系列接线端子 D'
    })

    const reference = JSON.parse(buildPbomUnderstandingReference(
      root,
      [root, child],
      undefined,
      validation()
    ))

    expect(reference.root).toEqual(expect.objectContaining({
      itemNumber: 'ASSEMBLY-001',
      name: '成品总装'
    }))
    expect(reference.keyChildren).toEqual([
      expect.objectContaining({
        id: 'child-row',
        itemNumber: '8JD5883601500',
        name: 'S70系列接线端子D',
        chineseDescription: 'S70 系列接线端子 D'
      })
    ])
    expect(reference.semanticInferenceFallback).toEqual(expect.objectContaining({
      enabled: true,
      missingFeatureKeys: ['product_series'],
      outputPolicy: expect.stringContaining('source=agent')
    }))
    expect(reference.semanticInferenceFallback.evidenceFieldPriority).toEqual(expect.arrayContaining([
      'itemNumber',
      'name',
      'chineseDescription',
      'hierarchy-and-cross-row-corroboration'
    ]))
  })
})

import { CanonicalEmbeddingSerializer } from './canonical-embedding-serializer'
import type { MaterialNormalizedDraft } from '../contracts'

describe('CanonicalEmbeddingSerializer', () => {
  const serializer = new CanonicalEmbeddingSerializer()

  it('serializes a normalized material deterministically regardless of attribute order', () => {
    const draft: MaterialNormalizedDraft = {
      materialKind: 'purchased_part',
      primaryCategoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING',
      canonicalName: '开口挡圈',
      aliases: ['卡簧', '挡圈', '卡簧'],
      materialNo: 'RR-006',
      baseUnitCode: 'PC',
      attributes: [
        { attributeCode: 'surface_treatment', value: { kind: 'enum', code: 'BLACK_OXIDE' } },
        { attributeCode: 'nominal_diameter', value: { kind: 'number', value: 6, unitCode: 'mm' } },
        { attributeCode: 'material_grade', value: { kind: 'text', value: '65Mn' } }
      ]
    }
    const reversed = { ...draft, attributes: [...(draft.attributes ?? [])].reverse() }

    expect(serializer.serializeDraft(draft, '1.0.0')).toEqual(serializer.serializeDraft(reversed, '1.0.0'))
    expect(serializer.serializeDraft(draft, '1.0.0')).toHaveLength(3)
  })

  it('never embeds price or source-row noise that is not part of the canonical contract', () => {
    const draft = {
      canonicalName: '开口挡圈',
      primaryCategoryCode: 'MECHANICAL_COMPONENT.RETAINING_RING',
      attributes: [{ attributeCode: 'nominal_diameter', value: { kind: 'number', value: 6, unitCode: 'mm' } }],
      rawDescription: 'Excel row comment',
      price: 12.5
    } as MaterialNormalizedDraft & { rawDescription: string; price: number }

    const texts = serializer.serializeDraft(draft, '1.0.0').map((item) => item.text).join('\n')
    expect(texts).not.toContain('12.5')
    expect(texts).not.toContain('Excel row comment')
    expect(texts).toContain('nominal_diameter=6 mm')
  })
})

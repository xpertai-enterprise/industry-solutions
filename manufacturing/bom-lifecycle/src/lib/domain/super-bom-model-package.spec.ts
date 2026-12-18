import JSZip from 'jszip'
import { createSuperBomModelPackage, parseSuperBomModelPackage } from './super-bom-model-package'
import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
import { importDigest, parseSuperBomImportPackage } from './super-bom-import-package'

const metadata = { familyCode: 'AUTO-MOTOR', familyName: '汽车电动机', version: '1.2', revision: 4, status: 'published' as const }
const model = superBomModelSchema.parse({ ...emptySuperBomModel(),
  sourceEvidence: [{ id: 'design', sourceType: 'human', evidenceText: '汽车电机工程定义' }],
  terminology: [{ canonicalTerm: '额定功率', aliases: ['电机功率'] }],
  requirementCategories: [{ code: 'electrical', name: '电气性能', evidenceIds: ['design'] }],
  featureDefinitions: [{ key: 'power', revision: 1, purposes: ['display'], name: '额定功率', categoryKey: 'electrical', requirementCategoryCode: 'electrical', valueType: 'number', unit: 'kW', options: [{ value: 150 }] }],
  featureAssignments: [{ key: 'power', definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root' }]
})

it('round trips the whole source-free model and selected-version metadata', async () => {
  const buffer = await createSuperBomModelPackage(model, metadata), parsed = parseSuperBomModelPackage(buffer)!
  expect(parsed.model).toEqual(model)
  expect(parsed.manifest.metadata).toEqual(metadata)
  expect(parsed.model.importDatasetRefs).toEqual([])
  expect(parsed.manifest.files.map(file => file.path)).toEqual(['model.json'])
  await expect(parseSuperBomImportPackage(buffer)).rejects.toThrow('import_member_missing')
})

it('rejects tampered model bytes and extra archive members', async () => {
  const zip = await JSZip.loadAsync(await createSuperBomModelPackage(model, metadata))
  zip.file('model.json', '{}')
  expect(() => parseSuperBomModelPackage(Buffer.from('not a zip'))).toThrow()
  const altered = await zip.generateAsync({ type: 'nodebuffer' })
  expect(() => parseSuperBomModelPackage(altered)).toThrow('完整性')
  const extra = await JSZip.loadAsync(await createSuperBomModelPackage(model, metadata))
  extra.file('coverage.json', '{}')
  const withExtra = await extra.generateAsync({ type: 'nodebuffer' })
  expect(() => parseSuperBomModelPackage(withExtra)).toThrow('完整性')
})

it('does not accept a source dataset reference even with recomputed hashes', async () => {
  const zip = await JSZip.loadAsync(await createSuperBomModelPackage(model, metadata))
  const payload = JSON.parse(await zip.file('model.json')!.async('string'))
  payload.importDatasetRefs = [{ datasetId: '10000000-0000-4000-8000-000000000001', sourceHash: 'a'.repeat(64), packageHash: 'b'.repeat(64) }]
  const bytes = Buffer.from(JSON.stringify(payload)), manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
  manifest.files = [{ path: 'model.json', bytes: bytes.length, sha256: importDigest(bytes) }]
  zip.file('model.json', bytes).file('manifest.json', JSON.stringify(manifest))
  const altered = await zip.generateAsync({ type: 'nodebuffer' })
  expect(() => parseSuperBomModelPackage(altered)).toThrow('不能省略')
})

it('checks either existing endpoint during real SBOM archive import', async () => {
  const zip = await JSZip.loadAsync(await createSuperBomModelPackage(model, metadata))
  const payload = JSON.parse(await zip.file('model.json')!.async('string'))
  payload.featureDerivations = [{ id: 'AUTO-POWER-HP', name: '汽车电机功率与马力', kind: 'numeric_mapping', bidirectional: true,
    sourceAssignmentRef: 'power', targetAssignmentRef: 'hp', sourceUnit: 'kW', targetUnit: 'hp', factor: 1000 / 745.6999,
    offset: 0, decimals: 2, reverseDecimals: 2, active: true, rationale: '机械马力工程标准', evidenceIds: ['design'] }]
  const archive = async () => {
    const bytes = Buffer.from(JSON.stringify(payload)), manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
    manifest.files = [{ path: 'model.json', bytes: bytes.length, sha256: importDigest(bytes) }]
    zip.file('model.json', bytes).file('manifest.json', JSON.stringify(manifest))
    return zip.generateAsync({ type: 'nodebuffer' })
  }
  const imported = parseSuperBomModelPackage(await archive())!
  expect(imported.model.featureDefinitions.find(d => d.key === 'hp')).toMatchObject({ valueType: 'number', unit: 'hp' })
  expect(parseSuperBomModelPackage(await createSuperBomModelPackage(imported.model, metadata))!.model).toEqual(imported.model)
  payload.features = []; payload.assignmentOrder = []
  const invalid = await archive()
  expect(() => parseSuperBomModelPackage(invalid)).toThrow('两端特征都不存在')
})

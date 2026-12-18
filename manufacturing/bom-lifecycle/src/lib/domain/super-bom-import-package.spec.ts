import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import JSZip from 'jszip'
import { importDigest, parseSuperBomImportPackage } from './super-bom-import-package'
import { modelFromImport, sourceFacts, descriptionCoverage, semanticFacts } from './super-bom-import-model'
import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
let directory: string, bytes: Buffer
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'auto-super-bom-'))
  execFileSync('python3', ['-c', `import sys\nfrom pathlib import Path\nsys.path.insert(0, sys.argv[1])\nfrom test_dynamic_bom_report import DynamicReportTests\nf=DynamicReportTests(); f.setUp(); f.output=Path(sys.argv[2]); first=f.row(); first[0][21]='-0.125'; second=f.row(2,'AUTO-PART-001','AUTO-PART-002'); f.write([first,second]); f.run_conversion(); f.temp.cleanup()`, resolve('scripts/super-bom-import'), directory])
  bytes = readFileSync(join(directory, readdirSync(directory).find(name => name.endsWith('.sbom.zip'))!))
})
afterAll(() => rmSync(directory, { recursive: true, force: true }))
async function modified(member: string, change: (value: unknown) => unknown) {
  const zip = await JSZip.loadAsync(bytes), raw = await zip.file(member)!.async('string')
  const value = member.endsWith('.jsonl') ? raw.trimEnd().split('\n').map(line => JSON.parse(line) as unknown) : JSON.parse(raw) as unknown
  const result = change(value), content = Buffer.from(member.endsWith('.jsonl') ? (result as unknown[]).map(row => JSON.stringify(row)).join('\n') + '\n' : JSON.stringify(result))
  zip.file(member, content)
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as { files: Array<{ path: string; bytes: number; sha256: string }> }
  manifest.files = manifest.files.map(row => row.path === member ? { path: member, bytes: content.length, sha256: importDigest(content) } : row)
  zip.file('manifest.json', JSON.stringify(manifest))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
it('reconstructs all source bytes and retains hierarchy, negative values, blank definitions and actual owners', async () => {
  const parsed = await parseSuperBomImportPackage(bytes), model = modelFromImport(parsed, randomUUID()), facts = [...sourceFacts(parsed)]
  expect(model.schemaVersion).toBe(2); expect(model.featureDefinitions).toHaveLength(57)
  expect(facts.filter(row => row.kind === 'node')).toHaveLength(2)
  expect(facts.find(row => row.kind === 'node')?.payload['quantityDecimal']).toBe('-0.125')
  expect(facts.some(row => row.kind === 'value' && row.payload['valueState'] === 'missing')).toBe(true)
  expect(facts.some(row => row.kind === 'value' && row.payload['ownerKind'] === 'material')).toBe(true)
  expect(model.featureDefinitions.every(row => row.options.length === 0)).toBe(true)
  expect(model).not.toHaveProperty('features')
})
it('rejects raw XLS and legacy model payloads', async () => {
  await expect(parseSuperBomImportPackage(Buffer.from('not a package'))).rejects.toThrow()
  expect(superBomModelSchema.safeParse({ features: [], nodes: [], rules: [] }).success).toBe(false)
  expect(superBomModelSchema.safeParse({ ...emptySuperBomModel(), features: [] }).success).toBe(false)
})
it('rejects a changed derived field even when package hashes have been recomputed', async () => {
  const changed = await modified('nodes.jsonl', raw => (raw as Array<Record<string, unknown>>).map((row, i) => i ? row : { ...row, quantityDecimal: '1' }))
  await expect(parseSuperBomImportPackage(changed)).rejects.toThrow('import_node_source_mismatch')
})
it('rejects altered source lines and orphaned occurrence references', async () => {
  const changed = await modified('source-records.jsonl', raw => (raw as Array<Record<string, unknown>>).map((row, i) => i ? row : { ...row, rawLines: ['corrupted\r\n', '\r\n'] }))
  await expect(parseSuperBomImportPackage(changed)).rejects.toThrow('import_source_reconstruction_failed')
  const orphan = await modified('nodes.jsonl', raw => (raw as Array<Record<string, unknown>>).map(row => ({ ...row, parentNodeKey: 'unknown' })))
  await expect(parseSuperBomImportPackage(orphan)).rejects.toThrow('import_parent_invalid')
})
it('preserves current definitions and constraints when rebinding a full export to its new dataset', async () => {
  const parsed = await parseSuperBomImportPackage(bytes), first = randomUUID(), second = randomUUID()
  const model = modelFromImport(parsed, first)
  model.featureDefinitions[0].aliases = ['汽车车型别名']
  model.featureAssignments[0].applicability = { all: [{ featureKey: model.featureAssignments[1].key, operator: 'exists' }] }
  const rebound = modelFromImport({ ...parsed, model }, second)
  expect(rebound.featureDefinitions).toEqual(model.featureDefinitions)
  expect(rebound.featureAssignments).toEqual(model.featureAssignments)
  expect(rebound.sourceEvidence[0].sourceFileRef).toBe(`dataset:${second}`)
})

it('covers every description character and every atomic value occurrence without merging repeated materials', async () => {
  const parsed = await parseSuperBomImportPackage(bytes), coverage = descriptionCoverage(parsed)
  for (const row of coverage) expect(row.fragments.map(f => f.text).join('')).toBe(row.text)
  const semantics = [...semanticFacts(parsed, coverage)]
  expect(semantics.filter(row => row.kind === 'description')).toHaveLength(coverage.length)
  expect(new Set(semantics.map(row => `${row.kind}:${row.key}`)).size).toBe(semantics.length)
  const parent = [...sourceFacts(parsed)].filter(row => row.kind === 'value' && row.payload['definitionRef'] === 'parent_specification_text')
  expect(parent.map(row => row.payload['ownerKind'])).toEqual(['root', 'node_instance'])
})

it('does not emit feature values from fragments reclassified as ordinary explanation', async () => {
  const parsed = await parseSuperBomImportPackage(bytes), coverage = descriptionCoverage(parsed)
  const row = coverage.find(row => row.fragments.some(fragment => fragment.status === 'candidate'))!
  const candidate = row.fragments.find(fragment => fragment.status === 'candidate')!
  expect(candidate).toBeDefined()
  candidate.status = 'ordinary'; candidate.reason = '工程复核确认是普通说明'
  const values = [...semanticFacts(parsed, coverage)].filter(fact => fact.kind === 'atomic_value')
  expect(values.some(fact => fact.descriptionKey === row.key && fact.payload['start'] === candidate.start)).toBe(false)
})

it('accepts only v3 package manifests and aggregates the full editable model without changing source members',async()=>{
  const {encodeSuperBomModelV3}=await import('./super-bom-exchange')
  const parsed=await parseSuperBomImportPackage(bytes),model=modelFromImport(parsed,randomUUID()),zip=await JSZip.loadAsync(bytes)
  const raw=Buffer.from(JSON.stringify(encodeSuperBomModelV3(model))),manifest=JSON.parse(await zip.file('manifest.json')!.async('string'))
  zip.file('model.json',raw);manifest.files.push({path:'model.json',bytes:raw.length,sha256:importDigest(raw)});zip.file('manifest.json',JSON.stringify(manifest))
  const result=await parseSuperBomImportPackage(await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}))
  expect(result.model).toEqual(model);for(const [name,source] of parsed.files)if(name!=='manifest.json')expect(result.files.get(name)).toEqual(source)
  manifest.schemaVersion=2;zip.file('manifest.json',JSON.stringify(manifest));await expect(parseSuperBomImportPackage(await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}))).rejects.toThrow('仅支持 v3')
})

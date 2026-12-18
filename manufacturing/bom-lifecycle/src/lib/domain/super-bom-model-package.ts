import JSZip from 'jszip'
import { z } from 'zod/v3'
import { encodeSuperBomModelV3, decodeSuperBomModelV3 } from './super-bom-exchange'
import { importDigest, readSuperBomArchiveMembers } from './super-bom-import-package'
import type { SuperBomModel } from './super-bom-model'

const metadataSchema = z.object({
  familyCode: z.string().trim().min(1).max(180), familyName: z.string().trim().min(1).max(180),
  version: z.string().trim().min(1).max(180), revision: z.number().int().positive(),
  status: z.enum(['draft', 'published', 'superseded', 'retired'])
}).strict()
const manifestSchema = z.object({
  format: z.literal('super-bom-model-package'), schemaVersion: z.literal(3),
  scope: z.literal('selected_version'), metadata: metadataSchema,
  files: z.array(z.object({ path: z.literal('model.json'), bytes: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict()).length(1)
}).strict()

/** A complete saved model, with evidence references but no fabricated source dataset. */
export async function createSuperBomModelPackage(model: SuperBomModel, metadata: z.infer<typeof metadataSchema>) {
  if (model.importDatasetRefs.length) throw new Error('模型包不能省略已关联的来源数据集')
  const bytes = Buffer.from(JSON.stringify(encodeSuperBomModelV3(model)), 'utf8')
  const manifest = manifestSchema.parse({ format: 'super-bom-model-package', schemaVersion: 3,
    scope: 'selected_version', metadata, files: [{ path: 'model.json', bytes: bytes.length, sha256: importDigest(bytes) }] })
  const archive = new JSZip().file('manifest.json', JSON.stringify(manifest)).file('model.json', bytes)
  return archive.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

export function parseSuperBomModelPackage(buffer: Buffer) {
  const files = readSuperBomArchiveMembers(buffer)
  const raw: unknown = JSON.parse(files.get('manifest.json')!.toString('utf8'))
  if (!raw || typeof raw !== 'object' || !('format' in raw) || raw.format !== 'super-bom-model-package') return undefined
  const manifest = manifestSchema.parse(raw), bytes = files.get('model.json'), member = manifest.files[0]
  if (files.size !== 2 || !bytes || bytes.length !== member.bytes || importDigest(bytes) !== member.sha256) {
    throw new Error('模型包文件或完整性校验失败')
  }
  const model = decodeSuperBomModelV3(JSON.parse(bytes.toString('utf8')))
  if (model.importDatasetRefs.length) throw new Error('模型包不能省略已关联的来源数据集')
  return { manifest, model, packageHash: importDigest(buffer) }
}

export type ParsedSuperBomModelPackage = NonNullable<ReturnType<typeof parseSuperBomModelPackage>>

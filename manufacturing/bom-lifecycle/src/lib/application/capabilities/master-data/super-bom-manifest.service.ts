import { Injectable } from '@nestjs/common'
import { parseDocument } from 'yaml'
import { z } from 'zod/v3'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import { superBomModelSchema, type SuperBomModel } from '../../../domain/super-bom-model'
import { SuperBomService } from './super-bom.service'

const MAX_MANIFEST_BYTES = 512 * 1024

const superBomManifestEnvelopeSchema = z.object({
  schemaVersion: z.literal(2),
  family: z.object({
    code: z.string().trim().min(1).max(120),
    name: z.string().trim().min(1).max(240),
    description: z.string().trim().max(2_000).optional()
  }).strict().optional(),
  version: z.string().trim().min(1).max(80).optional(),
  baseVersionId: z.string().uuid().optional(),
  model: z.unknown()
}).strict()

export interface SuperBomManifest {
  schemaVersion: 2
  family?: { code: string; name: string; description?: string }
  version?: string
  baseVersionId?: string
  model: SuperBomModel
}

@Injectable()
export class SuperBomManifestService {
  constructor(private readonly superBom: SuperBomService) {}

  parse(manifestYaml: string): SuperBomManifest {
    if (Buffer.byteLength(manifestYaml, 'utf8') > MAX_MANIFEST_BYTES) {
      throw new Error(`YAML Manifest 不能超过 ${MAX_MANIFEST_BYTES / 1024} KB`)
    }
    if (/^\s*<<\s*:/m.test(manifestYaml)) throw new Error('YAML Manifest 禁止使用合并键 <<')
    if (/(?:^|[\s:[{,\-])[&*][A-Za-z0-9_-]+(?=\s|$|[\]},])/m.test(manifestYaml)) {
      throw new Error('YAML Manifest 禁止使用别名或锚点')
    }
    if (/(?:^|[\s:[{,\-])![A-Za-z][A-Za-z0-9:_-]*/m.test(manifestYaml)) {
      throw new Error('YAML Manifest 禁止使用自定义 Tag')
    }
    const document = parseDocument(manifestYaml, {
      schema: 'core',
      merge: false,
      prettyErrors: true,
      uniqueKeys: true
    })
    if (document.errors.length) throw new Error(formatYamlErrors(document.errors))
    let raw: unknown
    try {
      raw = document.toJS({ maxAliasCount: 0 })
    } catch (error) {
      throw new Error(`YAML Manifest 禁止使用别名或锚点：${message(error)}`)
    }
    const result = superBomManifestEnvelopeSchema.safeParse(raw)
    if (!result.success) {
      throw new Error(`YAML Manifest Schema 校验失败：${result.error.issues.map((issue) => `${issue.path.join('.') || '$'} ${issue.message}`).join('；')}`)
    }
    const model = superBomModelSchema.parse(result.data.model)
    if (model.expectedRevision !== undefined) throw new Error('YAML Manifest 的 model 不得声明 expectedRevision')
    return { ...result.data, model }
  }

  async apply(scope: LifecycleScope, input: {
    mode: 'create' | 'replace_draft'
    manifestYaml: string
    changeSummary: string
    targetVersionId?: string
    expectedRevision?: number
  }) {
    const manifest = this.parse(input.manifestYaml)
    if (input.mode === 'replace_draft') {
      if (!input.targetVersionId || !input.expectedRevision) throw new Error('替换草稿必须提供 targetVersionId 和 expectedRevision')
      await this.superBom.saveModel(scope, input.targetVersionId, {
        ...toJsonObject(manifest.model),
        expectedRevision: input.expectedRevision
      })
      return this.superBom.getVersionSummary(scope, input.targetVersionId)
    }
    if (!manifest.family || !manifest.version) throw new Error('创建模式必须在 Manifest 中声明 family 和 version')
    const library = await this.superBom.listLibrary(scope)
    const family = library.find((item) => item.code === manifest.family!.code.trim().toUpperCase())
      ?? await this.superBom.createFamily(scope, manifest.family, { initialDraft: false })
    const draft = await this.superBom.createDraft(scope, {
      familyId: family.id,
      version: manifest.version,
      baseVersionId: manifest.baseVersionId,
      changeSummary: input.changeSummary
    })
    await this.superBom.saveModel(scope, draft.version.id, { ...toJsonObject(manifest.model), expectedRevision: draft.version.revision })
    return this.superBom.getVersionSummary(scope, draft.version.id)
  }
}

function formatYamlErrors(errors: Array<{ message: string; linePos?: Array<{ line: number; col: number }> }>) {
  return errors.map((error) => {
    const position = error.linePos?.[0]
    return `${position ? `第 ${position.line} 行第 ${position.col} 列：` : ''}${error.message}`
  }).join('；')
}

function message(error: unknown) {
  return error instanceof Error && error.message ? error.message : String(error)
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}

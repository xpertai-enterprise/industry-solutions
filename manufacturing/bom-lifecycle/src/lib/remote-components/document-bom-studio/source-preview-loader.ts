import { z } from 'zod/v3'
import { remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { checkResponse } from './action-failure'

const engineResponseSchema = z.object({ data: z.object({ script: z.string().min(1), css: z.string() }).strict() }).passthrough()
export const SOURCE_PREVIEW_ENGINE_MARKER = 'BomLifecycleSourcePreview'
type SourcePreviewEngines = NonNullable<Window['BomLifecycleSourcePreview']>
let pendingEngines: Promise<SourcePreviewEngines> | undefined

function previewRoot(): Window {
  return globalThis as unknown as Window
}

function isSourcePreviewEngines(value: unknown): value is SourcePreviewEngines {
  if (!value || typeof value !== 'object') return false
  const candidate = value as { PdfSourcePreview?: unknown; OfficeSourcePreview?: unknown }
  return typeof candidate.PdfSourcePreview === 'function' && typeof candidate.OfficeSourcePreview === 'function'
}

export function installSourcePreviewEngines(script: string, css: string): SourcePreviewEngines {
  const root = previewRoot()
  const style = root.document.createElement('style')
  style.dataset['sourcePreviewEngines'] = 'true'
  style.textContent = css
  root.document.head.appendChild(style)
  const element = root.document.createElement('script')
  element.textContent = script
  root.document.body.appendChild(element)
  const engines = root.BomLifecycleSourcePreview
  if (!isSourcePreviewEngines(engines)) throw new Error('原文件预览组件未就绪')
  return engines
}

export function loadSourcePreviewEngines(): Promise<SourcePreviewEngines> {
  const root = previewRoot()
  if (isSourcePreviewEngines(root.BomLifecycleSourcePreview)) return Promise.resolve(root.BomLifecycleSourcePreview)
  pendingEngines ??= remoteBridge.executeAction('load_source_preview_engines', {}).then((response: JsonObject) => {
    checkResponse(response)
    const payload = engineResponseSchema.parse(response).data
    if (!payload.script.includes(SOURCE_PREVIEW_ENGINE_MARKER)) throw new Error('原文件预览组件无效')
    return installSourcePreviewEngines(payload.script, payload.css)
  }).catch((error: unknown) => { pendingEngines = undefined; throw error })
  return pendingEngines
}

import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type {
  XpertRemoteComponentEntry,
  XpertResolvedViewHostContext,
  XpertViewActionResult,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  renderRemoteReactIframeHtml,
  type WorkspaceFileScope,
  type WorkspaceFilesApi,
  type WorkspacePortableFileReference
} from '@xpert-ai/plugin-sdk'
import type { LifecycleScope } from '../domain/types'

const requireFromHere = createRequire(__filename)
export const SOURCE_PREVIEW_ENGINE_MARKER = 'BomLifecycleSourcePreview'

export async function readSourcePreviewEngines(entryKey: string, componentRoot = join(dirname(__dirname), 'remote-components', entryKey)) {
  const [script, css] = await Promise.all([readFile(join(componentRoot, 'preview.js'), 'utf8'), readFile(join(componentRoot, 'preview.css'), 'utf8')])
  if (!script.includes(SOURCE_PREVIEW_ENGINE_MARKER)) throw new Error(`source_preview_engines_invalid:${entryKey}`)
  return { script, css }
}

export function scopeFromContext(context: XpertResolvedViewHostContext): LifecycleScope {
  const agent = context.hostState?.['agent']
  const agentKey = agent && typeof agent === 'object' && !Array.isArray(agent) && 'key' in agent && typeof agent.key === 'string' ? agent.key : undefined
  return {
    tenantId: context.tenantId ?? undefined,
    organizationId: context.organizationId ?? undefined,
    userId: context.userId ?? undefined,
    xpertId: context.hostId,
    agentKey,
    conversationId: stringContextValue(context, 'conversationId')
  }
}

export function viewWorkspaceFileScope(
  context: XpertResolvedViewHostContext,
  workspaceFiles?: Pick<WorkspaceFilesApi, 'scope'>
): WorkspaceFileScope {
  const bound = workspaceFiles?.scope
  const boundCatalog = trimOptionalId(bound?.catalog)
  const boundScopeId = trimOptionalId(bound?.scopeId)
  if (boundCatalog && boundScopeId) {
    return {
      tenantId: trimOptionalId(bound?.tenantId) ?? trimOptionalId(context.tenantId),
      organizationId: trimOptionalId(bound?.organizationId) ?? trimOptionalId(context.organizationId),
      userId: trimOptionalId(bound?.userId) ?? trimOptionalId(context.userId),
      catalog: boundCatalog as WorkspaceFileScope['catalog'],
      scopeId: boundScopeId,
      ...(trimOptionalId(bound?.projectId) ? { projectId: trimOptionalId(bound?.projectId) } : {}),
      ...(trimOptionalId(bound?.xpertId) ? { xpertId: trimOptionalId(bound?.xpertId) } : {}),
      ...(typeof bound?.isolateByUser === 'boolean' ? { isolateByUser: bound.isolateByUser } : {})
    }
  }

  const tenantId = trimOptionalId(context.tenantId)
  const organizationId = trimOptionalId(context.organizationId)
  const userId = trimOptionalId(context.userId)
  const projectId = context.hostType === 'project'
    ? trimOptionalId(context.hostId)
    : trimOptionalId(context.runtimeScope?.projectId)
  const xpertId = context.hostType === 'agent' ? trimOptionalId(context.hostId) : undefined
  const runtimeCatalog = trimOptionalId(context.runtimeScope?.workspaceFiles?.catalog)

  if (runtimeCatalog === 'users' && userId) {
    return { tenantId, organizationId, userId, catalog: 'users', scopeId: userId, isolateByUser: false }
  }
  if (projectId) {
    return {
      tenantId,
      organizationId,
      userId,
      catalog: 'projects',
      scopeId: projectId,
      projectId,
      ...(xpertId ? { xpertId } : {}),
      isolateByUser: false
    }
  }
  if (xpertId) {
    const catalog = runtimeCatalog === 'user-xperts' ? 'user-xperts' : 'xperts'
    return {
      tenantId,
      organizationId,
      userId,
      catalog,
      scopeId: xpertId,
      xpertId,
      isolateByUser: catalog === 'user-xperts'
    }
  }
  return { tenantId, organizationId, userId }
}

export function viewWorkspaceFileReference(
  context: XpertResolvedViewHostContext,
  options: { filePath: string; fileName: string; mimeType?: string | null; size?: number | null },
  workspaceFiles?: Pick<WorkspaceFilesApi, 'scope'>
): WorkspacePortableFileReference {
  return {
    source: 'platform.workspace.files',
    ...viewWorkspaceFileScope(context, workspaceFiles),
    filePath: options.filePath,
    workspacePath: options.filePath,
    originalName: options.fileName,
    name: options.fileName,
    mimeType: options.mimeType ?? null,
    ...(options.size !== undefined ? { size: options.size } : {})
  }
}

function trimOptionalId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function parameter(query: XpertViewQuery, key: string) {
  const value = query.parameters?.[key]
  return typeof value === 'string' ? value : undefined
}

export function inputString(input: Record<string, unknown> | undefined, key: string, required = false) {
  const value = input?.[key]
  const normalized = typeof value === 'string' ? value.trim() : ''
  if (required && !normalized) throw new Error(`${key} 不能为空`)
  return normalized || undefined
}

export function inputNumber(input: Record<string, unknown> | undefined, key: string) {
  const value = input?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function inputBoolean(input: Record<string, unknown> | undefined, key: string) {
  return input?.[key] === true
}

export function inputObject(input: Record<string, unknown> | undefined, key: string) {
  const value = input?.[key]
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} 必须是对象`)
  return value as Record<string, unknown>
}

export function success(message: string, data?: unknown): XpertViewActionResult {
  return { success: true, refresh: true, message: { en_US: message, zh_Hans: message }, ...(data === undefined ? {} : { data: data as never }) }
}

export function failure(error: unknown): XpertViewActionResult {
  const message = error instanceof Error ? error.message : String(error)
  return { success: false, message: { en_US: message, zh_Hans: message } }
}

export async function loadRemoteComponent(entryKey: string, title: string, options?: { publicWorkbenchOnly: true; preview?: boolean }): Promise<XpertRemoteComponentEntry> {
  const root = join(dirname(__dirname), 'remote-components', entryKey)
  const [appScript, appCss, react, reactDom, engines] = await Promise.all([
    readFile(join(root, 'app.js'), 'utf8'), readFile(join(root, 'app.css'), 'utf8'),
    readPackageFile('react', 'umd/react.production.min.js'), readPackageFile('react-dom', 'umd/react-dom.production.min.js'),
    options?.preview ? readSourcePreviewEngines(entryKey) : undefined
  ])
  return {
    html: renderRemoteReactIframeHtml({ title, lang: 'zh-Hans', reactUmd: react, reactDomUmd: reactDom, appCss: engines ? engines.css + '\n' + appCss : appCss,
      // Select the data source before the first render, including effects that run before the first read.
      // This hint is never used to authorize a request. The provider checks the host for every call.
      appScript: options?.publicWorkbenchOnly ? "document.documentElement.dataset.publicWorkbenchOnly = 'true';\n" + (engines ? engines.script + '\n;' : '') + appScript : appScript }),
    contentType: 'text/html; charset=utf-8'
  }
}

function readPackageFile(packageName: string, path: string) {
  const root = dirname(requireFromHere.resolve(`${packageName}/package.json`))
  return readFile(join(root, path), 'utf8')
}

function stringContextValue(context: XpertResolvedViewHostContext, key: string) {
  const value = (context as unknown as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : undefined
}

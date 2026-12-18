import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type {
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry
} from '@xpert-ai/contracts'

const requireFromHere = createRequire(__filename)

export function remoteView(entry: string): XpertExtensionViewManifest['view'] {
  return {
    type: 'remote_component',
    runtime: 'react',
    protocolVersion: 1,
    component: { isolation: 'iframe', entry },
    dataSource: { mode: 'platform' }
  }
}

export function unsupportedEntry(): XpertRemoteComponentEntry {
  return {
    html: '<!doctype html><html><body>Unsupported plugin component.</body></html>',
    contentType: 'text/html; charset=utf-8'
  }
}

export async function readPackageFile(packageName: string, relativePath: string): Promise<string> {
  const packageJsonPath = requireFromHere.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJsonPath), relativePath), 'utf8')
}

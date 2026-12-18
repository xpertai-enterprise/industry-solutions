import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SIMULATION } from './dist/lib/session.js'
import { ENTRY, SLOT, workbenchManifests } from './dist/lib/workbench.js'

const root = dirname(fileURLToPath(import.meta.url))
const [manifest] = workbenchManifests('agent', SLOT)

export default {
  title: 'Xpert Finance · 专业总账',
  workspaceRoot: root,
  instanceId: 'finance-preview',
  isolatedOrigin: true,
  component: { root: join(root, 'dist', 'remote-components', ENTRY), runtime: 'react' },
  hostContext: {
    manifest,
    initialQuery: {},
    payload: {},
    locale: 'zh-CN',
    theme: {
      mode: 'light',
      density: 'default',
      tokens: {
        colorMuted: '#f3f6f8',
        colorForeground: '#182c39',
        colorCardForeground: '#182c39',
        colorBorder: '#dce5ea',
        colorInput: '#dce5ea',
        colorPrimary: '#08796f',
        colorMutedForeground: '#607684',
        fontFamily: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
      }
    },
    debug: { enabled: false, production: true }
  },
  state: { item: { ...SIMULATION }, requests: 0 },
  handleRequest(message, { state }) {
    if (message.type !== 'requestData') throw new Error('This simulation exposes no host actions.')
    state.requests += 1
    return { data: { item: { ...state.item } } }
  }
}

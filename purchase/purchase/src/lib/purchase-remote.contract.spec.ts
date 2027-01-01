import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(process.cwd(), 'remote/main.tsx'), 'utf8')
const css = readFileSync(join(process.cwd(), 'remote/purchase.css'), 'utf8')

describe('Purchase remote Workbench boundary', () => {
  it('does not recreate Xpert platform tabs or an App-local SOP progress panel', () => {
    expect(source).not.toContain('当前 SOP')
    expect(source).not.toContain('概览 / 任务 / 对话 / 资料库 / 配置')
    expect(source).not.toContain('pp-assistant-stage')
    expect(source).toContain('Xpert 项目流水线')
    expect(source).toContain("target: 'project.pipelines'")
    expect(source).toContain("target: 'assistant.project'")
    expect(source).toContain("commandKey: 'workbench.project.create_from_app'")
    expect(source).toContain('采购项目上下文')
    expect(source).toContain("pipeline?.projectTypeKey ?? 'procurement-case'")
    expect(source).not.toContain('业务 App')
    expect(source).not.toContain('未选择采购项目')
    expect(source).not.toContain('投影</small>')
  })

  it('keeps all Purchase modules and cross-module scenarios on the business surface', () => {
    for (const key of [
      'requests',
      'sourcing',
      'agreements',
      'orders',
      'receiving',
      'invoicing',
      'finance',
      'exceptions',
      'evidence',
      'analytics'
    ]) {
      expect(source).toContain(`activeNav === '${key}'`)
    }
    expect(source).toContain('业务场景与交接')
    expect(source).toContain('Purchase App navigation')
    expect(source).toContain('pp-sidebar-nav')
    expect(source).not.toContain('pp-module-nav')
  })

  it('exposes a human decision boundary for Finance handoff', () => {
    expect(source).toContain('不自动过账或付款')
    expect(source).toContain('打开 Xpert 项目流程')
    expect(source).toContain("runAction('initiate_finance_handoff')")
  })

  it('uses host-controlled, redacted remote debug logging', () => {
    expect(source).toContain('configureRemoteDebug(message.debug)')
    expect(source).toContain('redactDebugData')
    expect(source).toContain("createPluginDebugLogger('purchase.remote')")
    expect(source).toContain('if (debugEnabled) console.debug')
  })

  it('uses shared Shadcn controls for project context and purchase request fields', () => {
    expect(source).toContain('SelectTrigger')
    expect(source).toContain('SelectContent')
    expect(source).toContain('SelectItem')
    expect(source).toContain('<Label htmlFor=')
    expect(source).toContain('<Input id=')
    expect(source).toContain('<Textarea id=')
    expect(source).not.toContain('<select')
    expect(source).not.toContain('<input')
    expect(source).not.toContain('<textarea')
  })

  it('applies the host theme bridge and uses a Shadcn Dialog for new requests', () => {
    expect(source).toContain('applyRemoteComponentTheme(')
    expect(source).toContain('window.XpertRemoteUI.applyTheme(theme)')
    expect(source).toContain('<Dialog open={draftOpen')
    expect(source).toContain('<DialogContent className="pp-request-dialog">')
    expect(source).toContain('<DialogTitle>新建采购申请</DialogTitle>')
    expect(css).toContain('--pp-bg: var(--background')
    expect(css).toContain('--pp-primary: var(--primary')
    expect(css).toContain('--pp-app-accent: #d97706')
    expect(css).toContain('--pp-sidebar-bg: color-mix(in srgb, var(--pp-app-accent)')
    expect(css).toContain('background: var(--pp-sidebar-bg)')
    expect(css).not.toContain('--pp-dark: var(--background')
    expect(css).not.toContain('background: #fff8f2')
    expect(css).not.toContain('background: #fcfbf9')
  })

  it('uses the host Project runtime scope and platform project options', () => {
    expect(source).toContain('runtimeScope?:')
    expect(source).toContain('message.runtimeScope')
    expect(source).toContain('context?.runtimeScope?.projectId')
    expect(source).toContain('data.meta.projectOptions')
    expect(source).toContain("target: 'assistant.project'")
  })

  it('opens a newly created Project from the action receipt payload', () => {
    expect(source).toContain('const created = result.data ?? result')
    expect(source).toContain('openCreatedProject(created.projectId)')
  })

  it('applies view context changes before refreshing after a project switch', () => {
    expect(source).toContain("event?.type === 'view.context.changed'")
    expect(source).toContain('runtimeScope: { ...current.runtimeScope, ...event.data.runtimeScope }')
    expect(source).toContain('initialQuery: { ...current.initialQuery, selectionId: undefined }')
    expect(source).toContain('void reload(null, true)')
  })
})

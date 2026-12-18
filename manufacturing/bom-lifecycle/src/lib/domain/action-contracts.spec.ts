jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { FLOW_NODES } from './flow/catalog/flow-nodes'
import { FlowTemplateRegistry } from './flow-template.registry'
import { FLOW_TEMPLATES } from './flow/templates'
import { DOCUMENT_ACTION_SCHEMAS } from '../document-bom/runtime/actions'

const root = join(__dirname, '..')
function source(path: string) {
  return ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true)
}
function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? files(path) : /\.tsx?$/.test(entry.name) && !/\.(spec|test)\.tsx?$/.test(entry.name) ? [relative(root, path)] : []
  })
}
function visit(node: ts.Node, action: (node: ts.Node) => void) {
  action(node); ts.forEachChild(node, child => visit(child, action))
}
const declared = new Set(FLOW_NODES.flatMap(node => node.allowedActionKeys))

describe('action declaration and dispatch contracts', () => {
  it('declares every literal service action gate in the flow catalog', () => {
    const missing: string[] = []
    for (const path of [...files(join(root, 'application')), ...files(join(root, 'technical-notice'))]) {
      visit(source(path), node => {
        if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== 'assertActionAvailable') return
        const argument = node.arguments.at(-1)
        if (!argument) return
        const keys = ts.isConditionalExpression(argument) ? [argument.whenTrue, argument.whenFalse] : [argument]
        for (const key of keys) if (ts.isStringLiteral(key) && !declared.has(key.text)) missing.push(`${path}: ${key.text}`)
      })
    }
    expect(missing).toEqual([])
  })

  it('declares each gated flow View action, except explicit global dispatch routes', () => {
    const missing: string[] = []
    let checked = 0
    visit(source('view/bom-lifecycle-flow-view.provider.ts'), node => {
      if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'FLOW_ACTION_FEATURES' || !node.initializer || !ts.isObjectLiteralExpression(node.initializer)) return
      for (const property of node.initializer.properties) {
        if (!ts.isPropertyAssignment(property)) continue
        checked++
        const key = property.name.getText().replace(/^['"]|['"]$/g, '')
        if (!declared.has(key) && !['create_case', 'refresh', 'run_flow_node_agent', 'open_case_project'].includes(key)) missing.push(key)
      }
    })
    expect(checked).toBeGreaterThan(20)
    expect(missing).toEqual([])
  })

  it('routes every Studio action schema to an explicit runtime handler or transport rejection', () => {
    const handled: string[] = []
    visit(source('document-bom/runtime/document-runtime.service.ts'), node => {
      if (ts.isCaseClause(node) && ts.isStringLiteral(node.expression)) handled.push(node.expression.text)
    })
    expect(handled.sort()).toEqual(Object.keys(DOCUMENT_ACTION_SCHEMAS).sort())
  })

  it('accepts literal Studio UI actions through declared schemas or the node execution route', () => {
    const allowed = new Set([...Object.keys(DOCUMENT_ACTION_SCHEMAS), 'run_document_node', 'cancel_product_intake'])
    const checked = new Set<string>(); const missing: string[] = []
    for (const path of files(join(root, 'remote-components/document-bom-studio'))) {
      visit(source(path), node => {
        if (!ts.isCallExpression(node) || !['action', 'onAction', 'permitted'].includes(node.expression.getText().split('.').at(-1) ?? '')) return
        const key = node.arguments[0]
        if (!key || !ts.isStringLiteral(key)) return
        checked.add(key.text)
        if (!allowed.has(key.text)) missing.push(`${path}: ${key.text}`)
      })
    }
    expect(checked.size).toBeGreaterThan(20)
    expect(missing).toEqual([])
  })

  it.each(FLOW_TEMPLATES.filter(template => template.nodeKeys.includes('technical-bom-draft')))(
    'allows BOM line editing at the draft node in $templateKey@$version', template => {
      expect(new FlowTemplateRegistry().assertActionAvailable(template.templateKey, template.version, 'upsert_bom_line'))
        .toMatchObject({ nodeKey: 'technical-bom-draft', accountableRoleKey: 'bom_engineer' })
    }
  )

  it.each(FLOW_TEMPLATES.filter(template => template.nodeKeys.some(key => ['source-package', 'sales-inquiry-source-package', 'external-technical-notice'].includes(key))))(
    'keeps single, batch and sync source actions in $templateKey@$version', template => {
      const registry = new FlowTemplateRegistry()
      for (const key of ['register_source', 'register_all_sources', 'sync_source', 'upload_case_document']) {
        expect(registry.assertActionAvailable(template.templateKey, template.version, key).allowedActionKeys).toContain(key)
      }
    }
  )
})

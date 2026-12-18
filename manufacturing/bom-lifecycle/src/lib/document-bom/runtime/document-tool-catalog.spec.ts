import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { documentBomBlueprint } from '../blueprints'
import { documentExecutionOwner } from '../../integration/project-pipeline/constants'
import { DOCUMENT_STAGE_ACTIONS, documentStageToolNames } from './capability-contracts'

it('uses identical contract and sales order tasks', () => {
  expect(documentBomBlueprint('sales_order').tasks).toEqual(documentBomBlueprint('contract').tasks)
})

// Internal architecture documents are excluded from public distributions.
const catalogPath = resolve(__dirname, '../../../../docs/架构/中间件与工具清单.md')
const testWithCatalog = existsSync(catalogPath) ? it : it.skip
testWithCatalog('keeps the documented contract/order node tools equal to the runtime allowlists', () => {
  const tasks = documentBomBlueprint('contract').tasks
  const nodeKeys = [...tasks.map(task => task.nodeKey), ...Object.keys(DOCUMENT_STAGE_ACTIONS).filter(key => !tasks.some(task => task.nodeKey === key))]
  const rows = nodeKeys.map(nodeKey => {
    const task = tasks.find(item => item.nodeKey === documentExecutionOwner(nodeKey))!
    const label = nodeKey === task.nodeKey ? task.title.zh_Hans : nodeKey
    const owner = task.role === 'technical_engineer' ? '技术征询工程助手' : 'BOM 工程助手'
    const tools = documentStageToolNames(nodeKey)
    return `| ${label}（\`${nodeKey}\`） | ${owner} | ${tools.length ? tools.map(name => `\`${name}\``).join('<br />') : '无 Agent 工具，使用 View 操作'} |`
  })
  const expected = ['| 流程节点 | 数字专家 | 当次任务可用工具 |', '| --- | --- | --- |', ...rows].join('\n')
  const document = readFileSync(catalogPath, 'utf8')
  const table = document.split('<!-- document-node-tools:start -->')[1]?.split('<!-- document-node-tools:end -->')[0]?.trim()
  expect(table).toBe(expected)
})

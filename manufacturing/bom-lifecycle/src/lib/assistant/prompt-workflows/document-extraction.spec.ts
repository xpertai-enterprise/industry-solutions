import { HumanMessage, SystemMessage } from '@langchain/core/messages'
import { contractProductsWorkflow, productFeaturesWorkflow, sourceScanWorkflow, extractionWorkflow, assertExtractionWorkflowLoaded, productExtractionWorkflows, productWorkflowsForKind } from './document-extraction'
import { rolePromptWorkflows, roleCommandProfile } from './registry'

it('dispatches independent tasks without introducing contract steps into notice or other stages', () => {
  expect(extractionWorkflow('contract', 'document-products')).toBe(contractProductsWorkflow)
  expect(extractionWorkflow('sales_order', 'document-products')).toBe(contractProductsWorkflow)
  expect(() => extractionWorkflow('technical_notice', 'document-products')).toThrow('已停用')
  expect(productWorkflowsForKind('technical_notice')).toEqual([])
  expect(extractionWorkflow('contract', 'product-change-review')).toBeUndefined()
  expect(productFeaturesWorkflow.definition.template).toContain('productScope')
})

it('splits field extraction from the independent source requirement scan', () => {
  expect(sourceScanWorkflow.name).toBe('bom-scan-source-requirements')
  expect(extractionWorkflow('contract', 'product-features', sourceScanWorkflow.name)).toBe(sourceScanWorkflow)
  expect(extractionWorkflow('sales_order', 'product-features', sourceScanWorkflow.name)).toBe(sourceScanWorkflow)
  // The field workflow no longer drives the per-chunk scan loop; the scan workflow does not run evidence specialists.
  expect(productFeaturesWorkflow.definition.template).not.toContain('独立执行模型外要求发现')
  expect(productFeaturesWorkflow.definition.template).toContain('不执行 document_requirement_scan')
  expect(sourceScanWorkflow.definition.template).toContain('document_requirement_scan')
  expect(sourceScanWorkflow.definition.template).not.toContain('document-evidence-specialist')
  expect(sourceScanWorkflow.definition.template).toContain('results 数组')
  expect(sourceScanWorkflow.definition.template).toContain('run_budget_reached')
  expect(sourceScanWorkflow.definition.template).toContain('最多修正一次')
  expect(sourceScanWorkflow.definition.template).not.toContain('view=text, limit=1')
  const violation = (run: () => unknown): { code: string } => { try { run() } catch (error) { return error as { code: string } } ; throw new Error('expected a violation') }
  expect(violation(() => extractionWorkflow('contract', 'product-features', 'bom-extract-unknown')).code).toBe('product_workflow_unknown')
  expect(() => assertExtractionWorkflowLoaded([new HumanMessage(productFeaturesWorkflow.definition.template)], sourceScanWorkflow)).toThrow('未加载或版本不匹配')
  expect(rolePromptWorkflows('bom_engineer').map(w => w.name)).toContain(sourceScanWorkflow.name)
})

it('registers commands and contributed workflows from the same role-scoped registry', () => {
  for (const role of ['inquiry_engineer', 'bom_engineer'] as const) {
    const workflows = rolePromptWorkflows(role)
    expect(roleCommandProfile(role).commands.map(c => c.name)).toEqual(workflows.map(w => w.name))
  }
  expect(rolePromptWorkflows('inquiry_engineer').map(w => w.name)).toEqual([contractProductsWorkflow.name])
  expect(rolePromptWorkflows('bom_engineer').map(w => w.name)).toContain(productFeaturesWorkflow.name)
  expect(rolePromptWorkflows('commercial_engineer')).toEqual([])
})

it('requires the expanded current workflow, rejects stale hash, unrelated commands and system-only markers', () => {
  const w = productFeaturesWorkflow
  expect(() => assertExtractionWorkflowLoaded([new HumanMessage(w.definition.template)], w)).not.toThrow()
  for (const message of [new HumanMessage(w.message({ mode: 'initial' })), new HumanMessage(contractProductsWorkflow.definition.template), new HumanMessage(w.definition.template.replace(w.hash, 'stale')), new SystemMessage(w.definition.template)]) {
    expect(() => assertExtractionWorkflowLoaded([message], w)).toThrow('未加载或版本不匹配')
  }
})

it('resolves the user-selected extraction strategy and rejects unknown or kind-mismatched keys', () => {
  const [contractEntry] = productExtractionWorkflows
  expect(contractEntry.recommended).toBe(true)
  expect(extractionWorkflow('contract', 'document-products', contractProductsWorkflow.name)).toBe(contractProductsWorkflow)
  const violation = (run: () => unknown): { code: string } => { try { run() } catch (error) { return error as { code: string } } ; throw new Error('expected a violation') }
  expect(violation(() => extractionWorkflow('contract', 'document-products', 'bom-extract-notice-bom')).code).toBe('product_workflow_unknown')
  expect(violation(() => extractionWorkflow('contract', 'document-products', 'bom-extract-missing')).code).toBe('product_workflow_unknown')
  expect(violation(() => extractionWorkflow('contract', 'product-features', contractProductsWorkflow.name)).code).toBe('product_workflow_unknown')
  expect(violation(() => extractionWorkflow('contract', 'product-change-review', contractProductsWorkflow.name)).code).toBe('product_workflow_not_selectable')
  expect(extractionWorkflow('contract', 'product-features')).toBe(productFeaturesWorkflow)
  expect(productWorkflowsForKind('contract').map(e => e.label)).toEqual(['合同供货明细表'])
})

it('derives the inquiry engineer role workflows from the selection registry in stable order', () => {
  expect(rolePromptWorkflows('inquiry_engineer').map(w => w.name)).toEqual(productExtractionWorkflows.map(e => e.key))
  expect(productExtractionWorkflows.every(e => e.workflow.hash === e.workflow.definition.template.match(/hash="([0-9a-f]{64})"/)?.[1])).toBe(true)
})

it('selects a combined analysis workflow with both source coverage and field extraction', () => {
  const combined = extractionWorkflow('contract', 'product-features', 'bom-analyze-product-requirements')!
  expect(combined.definition.template).toContain('document-evidence-specialist')
  expect(combined.definition.template).toContain('document_requirement_scan')
  expect(combined.definition.template).not.toContain('不执行 document_requirement_scan')
  expect(combined.definition.template).toContain('run_budget_reached')
  expect(combined.definition.template).toContain('不等待模型进化')
  expect(rolePromptWorkflows('bom_engineer')).toContain(combined.definition)
  expect(() => assertExtractionWorkflowLoaded([new HumanMessage(combined.definition.template)], combined)).not.toThrow()
})

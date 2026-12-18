jest.mock('../bom-lifecycle-flow/src/bridge', () => ({ remoteBridge: { executeAction: jest.fn() } }))
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { installSourcePreviewEngines, loadSourcePreviewEngines } from './source-preview-loader'

const script = 'globalThis.BomLifecycleSourcePreview = { PdfSourcePreview: function PdfSourcePreview() {}, OfficeSourcePreview: function OfficeSourcePreview() {} }'
const styles: string[] = []

beforeEach(() => {
  styles.length = 0
  const root = globalThis as { window?: typeof globalThis; document?: object }
  root.window = globalThis
  root.document = {
    head: { appendChild(node: { textContent?: string }) { if (node.textContent) styles.push(node.textContent) } },
    body: { appendChild(node: { textContent?: string }) { if (node.textContent) globalThis.eval(node.textContent) } },
    createElement: () => ({ dataset: {}, textContent: '' })
  }
  delete root.window.BomLifecycleSourcePreview
})

it('installs preview engines from the separate studio bundle', () => {
  const engines = installSourcePreviewEngines(script, '.preview{color:red}')
  expect(engines.PdfSourcePreview).toBe(globalThis.BomLifecycleSourcePreview?.PdfSourcePreview)
  expect(styles).toEqual(['.preview{color:red}'])
})

it('loads preview engines once through the studio action', async () => {
  const executeAction = remoteBridge.executeAction as jest.Mock
  executeAction.mockResolvedValue({ success: true, data: { script, css: '' } })
  const first = await loadSourcePreviewEngines()
  const second = await loadSourcePreviewEngines()
  expect(second).toBe(first)
  expect(executeAction).toHaveBeenCalledTimes(1)
  expect(executeAction).toHaveBeenCalledWith('load_source_preview_engines', {})
})

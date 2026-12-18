import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('BOM ontology management Remote View', () => {
  const main = readFileSync(join(__dirname, 'main.tsx'), 'utf8')

  it('uses the closed host bridge with timeout and notifications', () => {
    expect(main).toContain("post('ready')")
    expect(main).toContain("request('requestData'")
    expect(main).toContain("request('executeAction'")
    expect(main).toContain("request('invokeClientCommand'")
    expect(main).toContain("post('notify'")
    expect(main).toContain('REQUEST_TIMEOUT_MS')
  })

  it('keeps overwrite confirmation and admin actions inside the management view', () => {
    expect(main).toContain('AlertDialog')
    expect(main).toContain("'sync_quick_quotation_ontology_definition'")
    expect(main).toContain("'export_quick_quotation_ontology_template'")
    expect(main).toContain("'workbench.file.download'")
    expect(main).toContain("download('rdfxml')")
    expect(main).toContain("download('turtle')")
  })
})

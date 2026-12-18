import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('drawing material remote workbench query lifecycle', () => {
  const source = readFileSync(join(__dirname, 'main.tsx'), 'utf8')

  it('does not pass render-local async query or action callbacks into workbenches', () => {
    expect(source).not.toContain('requestData={async')
    expect(source).not.toContain('executeAction={async')
    expect(source).not.toContain('executeFileAction={async')
  })

  it('loads upload batches only from the explicit open command', () => {
    expect(source).toContain('const openUploadDialog = React.useCallback')
    expect(source).toContain('onOpenChange={setUploadDialogOpen}')
    expect(source).not.toMatch(/onOpenChange=\{\(open\)[\s\S]{0,180}loadUploadBatches/)
  })

  it('opens and downloads Workspace files only after host-issued access grants', () => {
    const pricing = readFileSync(join(__dirname, 'material-pricing-workbench.tsx'), 'utf8')
    const priceMain = readFileSync(join(__dirname, '..', '..', 'material-price-list', 'src', 'main.tsx'), 'utf8')

    expect(source).toContain("request('requestFileAccess', { fileKey, targetId, purpose })")
    expect(source).toContain("accessWorkspaceFile(file, 'preview')")
    expect(source).toContain("accessWorkspaceFile(file, 'download')")
    expect(source).not.toContain("readString(value['fileUrl'])")
    expect(pricing).toContain('props.downloadFile(file, text.templateFileName)')
    expect(priceMain).toContain("request('requestFileAccess'")
  })

  it('keeps the material-profile detail header compact and limits navigation to the active workflow', () => {
    const registry = readFileSync(join(__dirname, 'registry-workbench.tsx'), 'utf8')

    expect(source).toContain('description={messages.sectionDescriptions.registry}')
    expect(source).not.toContain('<span>{messages.title}</span><span>/</span><span>{messages.tabs[tab]}</span>')
    expect(registry).not.toContain("{ value: 'mappings', label: 'mappings' }")
    expect(registry).not.toContain("{ value: 'sync_runs', label: 'syncAudit' }")
    expect(registry).not.toContain("{ value: 'proposals', label: 'proposalNavigation' }")
    expect(registry).not.toContain("mutate('preview_drawing_registry_sync'")
    expect(registry).toContain("<RequiredStateIcon required={item['required'] === true} text={text} />")
  })
})

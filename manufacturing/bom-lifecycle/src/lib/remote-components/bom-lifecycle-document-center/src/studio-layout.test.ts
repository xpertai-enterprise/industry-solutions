import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Document center studio layout contract', () => {
  const source = readFileSync(join(__dirname, 'main.tsx'), 'utf8')
  const i18nSource = readFileSync(join(__dirname, 'i18n.ts'), 'utf8')

  it('uses independently resizable and collapsible navigator and preview panels', () => {
    expect(source).toContain('<ResizablePanelGroup')
    expect(source).toContain('<ResizablePanel id="document-navigator"')
    expect(source).toContain('<ResizablePanel id="document-preview"')
    expect(source).toContain('collapsedSize="44px" collapsible')
    expect(source).toContain('data-testid="document-center-navigator-resize"')
    expect(source).toContain('data-testid="document-center-preview-resize"')
  })

  it('renders business documents as an expandable three-level tree', () => {
    expect(source).toContain('role="tree"')
    expect(source).toContain('role="treeitem"')
    expect(source).toContain("expandedFolders.has('business')")
    expect(source).toContain("level={3}")
    expect(source).toContain('icon: FileCheckIcon')
    expect(source).toContain('icon: FileSpreadsheetIcon')
    expect(source).toContain('icon: ShieldCheckIcon')
    expect(source).toContain('icon: Image01Icon')
    expect(source).toContain('icon={folder.icon}')
  })

  it('queries scope and business-folder filters on the server and resets pagination state', () => {
    expect(source).toContain("targetScope: nextScope")
    expect(source).toContain("sourceType: folder.sourceType")
    expect(source).toContain("const visibleDocuments = documents")
    expect(source).not.toContain("documents.filter((document)")
    expect(source).toContain("loadDocuments(selectedCaseId, search, 1, scope, folder.key)")
    expect(source).toContain("setDocumentCounts(objectValue(meta?.['counts']))")
  })

  it('uses the selected ChatKit Project before loading Case documents', () => {
    expect(source).toContain('await loadCaseProjectSelection()')
    expect(source).toContain("selection.projectId ? selection.case?.id ?? '' : initialSelection.current")
    expect(source).toContain("parameters: { table: 'case_scopes', caseId: currentId }")
    expect(source).toContain('<CustomerScenarioCascader')
    expect(source).toContain("openCaseProject(caseId, 'bom_lifecycle_document_center'")
  })

  it('only exposes upload after selecting a typed leaf folder and locks its destination', () => {
    expect(source).toContain("scopeFilter !== 'all' && selectedFolder")
    expect(source).toContain('openUploadForSelectedFolder')
    expect(source).toContain('sourceType={sourceType}')
    expect(source).toContain("i18n.t('uploadLockedHint')")
    expect(source).not.toContain('onClick={() => setUploadOpen(true)}')
    expect(source).not.toContain('setTargetScope:')
    expect(source).not.toContain('setSourceType:')
  })

  it('offers a confirmed destructive action from the list and preview', () => {
    expect(source).toContain("remoteBridge.executeAction('delete_document'")
    expect(source).toContain('<AlertDialog')
    expect(source).toContain("i18n.t('deleteSharedDescription')")
    expect(source).toContain('setDeleteTarget(document)')
    expect(source).toContain('setDeleteTarget(selectedDocument)')
    expect(source).toContain("visibleDocuments.some((item) => stringValue(item['id']) === current)")
  })

  it('publishes the selected Case through the shared Assistant context contract', () => {
    expect(source).toContain('ASSISTANT_CONTEXT_SET_COMMAND')
    expect(source).toContain("viewKey: 'bom_lifecycle_document_center'")
    expect(source).toContain('bomLifecycleFlow:')
    expect(source).toContain('bomLifecycleCaseId: selectedCaseId')
  })

  it('publishes exact selected documents before sending ordinary knowledge questions', () => {
    expect(source).toContain("const KNOWLEDGE_WORKBENCH_CONTEXT_KEY = 'knowledgebase_workbench'")
    expect(source).not.toContain("table: 'retrieval_scope'")
    expect(source).not.toContain('caseKnowledgeFolders:')
    expect(source).not.toContain('customerSharedKnowledgeFolders:')
    expect(source).toContain('documentIds: ids')
    expect(source).toContain("knowledgebaseId: knowledgebaseIds[0]")
    expect(source).toContain("remoteBridge.invokeClientCommand('assistant.chat.send_message'")
    expect(source).toContain('newThread: true')
    expect(source.indexOf('documentIds: ids')).toBeLessThan(
      source.indexOf("remoteBridge.invokeClientCommand('assistant.chat.send_message'")
    )
    expect(source).not.toContain("documentIds: ids.join(', ')")
    expect(i18nSource).not.toContain('KnowledgeDocument IDs:')
    expect(i18nSource).toContain('Case 资料知识检索工具')
    expect(i18nSource).toContain('不要在回答中显示内部文档 ID')
  })

})

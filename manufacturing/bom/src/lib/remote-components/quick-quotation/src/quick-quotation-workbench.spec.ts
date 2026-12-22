import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Quick quotation Remote Workbench architecture', () => {
  const root = __dirname

  it('keeps Super BOM master data in a separate Remote View entry', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const library = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'super-bom-library.tsx'), 'utf8')
    const libraryMain = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'main.tsx'), 'utf8')

    expect(main).not.toContain('<SuperBomLibrary')
    expect(main).not.toContain("type Workspace = 'projects' | 'super-bom'")
    expect(libraryMain).toContain('<SuperBomLibrary')
    expect(libraryMain).toContain("table: 'super_bom_library'")
    expect(library).toContain("'features' | 'featureBindings' | 'nodes' | 'rules'")
    expect(library).toContain('AlertDialog')
    expect(library).toContain("from '@xpert-ai/shadcn-ui'")
  })

  it('refreshes the Super BOM library after forwarded Agent middleware events', () => {
    const libraryMain = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'main.tsx'), 'utf8')

    expect(libraryMain).toContain("message.type === 'hostEvent'")
    expect(libraryMain).toContain('refreshFromHost?.()')
    expect(libraryMain).toContain('refreshFromHost = () => { void refresh() }')
  })

  it('maps host button theme tokens through official shadcn data slots without a fixed business height', () => {
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')
    expect(styles).toContain("[data-slot='button'][data-size='sm']")
    expect(styles).toContain('var(--xui-button-height-sm')
    expect(styles).not.toContain('.qq-button {')
  })

  it('keeps selectable list text readable on neutral hover and active backgrounds', () => {
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(styles).toContain("[data-slot='button'].qq-family-item:hover")
    expect(styles).toContain("[data-slot='button'].qq-version-item:hover")
    expect(styles).toContain('color: var(--xui-color-foreground, #171717)')
  })

  it('keeps Super BOM version metadata separated in narrow master-detail panes', () => {
    const library = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'super-bom-library.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(library).toContain('className="qq-version-item-head"')
    expect(library).toContain('className="qq-version-item-meta"')
    expect(styles).toMatch(/\.qq-version-item\s*\{[^}]*display:\s*grid;[^}]*min-height:\s*92px;/s)
    expect(styles).toMatch(/\.qq-version-item-head\s*\{[^}]*grid-template-columns:\s*16px minmax\(0, 1fr\) auto;/s)
    expect(styles).toMatch(/\.qq-version-item-meta\s*\{[^}]*padding-left:\s*23px;/s)
  })

  it('keeps Super BOM family identity and usage metadata in separate rows', () => {
    const library = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'super-bom-library.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(library).toContain('className="qq-family-item-head"')
    expect(library).toContain('className="qq-family-item-code"')
    expect(library).toContain('className="qq-family-item-meta"')
    expect(styles).toMatch(/\.qq-family-item\s*\{[^}]*min-height:\s*108px;[^}]*padding-left:\s*16px;/s)
    expect(styles).toMatch(/\.qq-family-item-head\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;/s)
    expect(styles).toMatch(/\.qq-family-item-meta\s*>\s*small\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;/s)
  })

  it('reserves space for editor focus rings without clipping field labels', () => {
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(styles).toMatch(/\.qq-editor-fields\s*\{[^}]*overflow:\s*auto;[^}]*padding:\s*4px 5px 6px 4px;/s)
    expect(styles).toMatch(/\.qq-editor-fields \.qq-field\s*\{[^}]*min-width:\s*0;[^}]*padding:\s*2px;/s)
  })

  it('localizes feature matching policy options without changing persisted enum values', () => {
    const library = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'super-bom-library.tsx'), 'utf8')

    expect(library).toContain("matchMode: ['exact', 'set_contains', 'numeric_range', 'semantic']")
    expect(library).toContain("missingPolicy: ['block', 'warn', 'ignore']")
    expect(library).toContain("exact: '精确匹配'")
    expect(library).toContain("block: '缺失时阻断'")
    expect(library).toContain("exact: 'Exact match'")
    expect(library).toContain("block: 'Block if missing'")
    expect(library).toContain("featurePolicyOptionLabel(locale, 'matchMode', value)")
    expect(library).toContain("featurePolicyOptionLabel(locale, 'missingPolicy', value)")
    expect(library).toContain("featurePolicyOptionLabel(locale, 'matchMode', matchMode)")
  })

  it('preserves raw validation detail when the localized action error is generic', () => {
    const libraryMain = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'main.tsx'), 'utf8')

    expect(libraryMain).toContain("const raw = stringValue(data?.['error'])")
    expect(libraryMain).toContain('detail.includes(generic)')
    expect(libraryMain).toContain('`${detail} ${raw}`')
  })

  it('downloads the selected Super BOM as a round-trip template and can overwrite the current draft', () => {
    const library = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'super-bom-library.tsx'), 'utf8')
    const libraryMain = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'main.tsx'), 'utf8')

    expect(library).toContain('onDownloadTemplate')
    expect(library).toContain("downloadTemplate: '下载模板'")
    expect(library.indexOf('onClick={onImport}')).toBeLessThan(library.indexOf('onClick={onDownloadTemplate}'))
    expect(libraryMain).toContain("executeAction('download_super_bom_template'")
    expect(libraryMain).toContain("request('requestFileAccess', { fileKey, targetId, purpose: 'download' })")
    expect(libraryMain).toContain('requestFileAccess(fileKey, targetId)')
    expect(libraryMain).toContain('downloadWorkspaceFile')
    expect(libraryMain).toContain("overwriteDraft: '覆盖当前草稿'")
    expect(libraryMain).toContain("targetVersionId: stringValue(selectedVersion?.['id']), expectedRevision: numberValue(selectedVersion?.['revision'])")
  })

  it('renders product configuration from version Features and no longer exposes a free-form fact dialog', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const configuration = readFileSync(join(root, 'product-configuration.tsx'), 'utf8')

    expect(main).toContain('<ProductConfiguration')
    expect(main).not.toContain('function FactDialog')
    expect(configuration).toContain("type === 'enum'")
    expect(configuration).toContain("type === 'multi_enum'")
    expect(configuration).toContain("type === 'boolean'")
    expect(configuration).toContain("type === 'number'")
    expect(configuration).toContain("from '@xpert-ai/shadcn-ui'")
    expect(main).toContain('upload_quick_quotation_source')
    expect(configuration).toContain("onReviewFact(fact, 'accept')")
    expect(configuration).toContain("onReviewFact(fact, 'reject')")
    expect(configuration).toContain('onReviewFacts(batchReviewFacts)')
    expect(configuration).toContain("stringValue(item['status']) === 'confirmed'")
    expect(configuration).toContain("stringValue(material?.['conversationId'])")
    expect(configuration).toContain('onOpenExecution(source)')
    expect(configuration).toContain('sourceExecutionState(source, material)')
    expect(configuration).toContain('formatExecutionDuration(source, material, executionState, executionNow)')
    expect(configuration).toContain('className="qq-spin"')
    expect(configuration).toContain("executionDuration: '耗时'")
    expect(main).toContain('WORKBENCH_ASSISTANT_CONVERSATION_TARGET')
    expect(main).toContain('WORKBENCH_NAVIGATION_OPEN_COMMAND')
  })

  it('publishes the selected project ontology and exposes its stable resource id', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')

    expect(main).toContain("executeAction('publish_quick_quotation_ontology'")
    expect(main).toContain('t.publishSemanticSnapshot')
    expect(main).not.toContain("'export_quick_quotation_ontology_template'")
    expect(main).not.toContain('downloadOntologyTemplate')
    expect(main).toContain("ontologyPublication['resourceId']")
    expect(main).toContain('role="status"')
    expect(main).toContain("post('notify'")
    expect(main).toContain('30_000')
  })

  it('downloads formal quotation workbooks through a host-issued file access grant', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')

    expect(main).toContain("request('requestFileAccess', { fileKey, targetId, purpose })")
    expect(main).toContain('requestFileAccess(fileKey, projectId)')
    expect(main).toContain("requestFileAccess(fileKey, targetId, 'preview')")
    expect(main).not.toContain("fetch(url, { credentials: 'include' })")
  })

  it('renders the frozen component context with evidence navigation in the Technical BOM stage', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const panel = readFileSync(join(root, 'technical-context-panel.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'technical-context.css'), 'utf8')

    expect(main).toContain('<TechnicalContextPanel')
    expect(main).toContain("snapshot={technical['componentContextSnapshot']}")
    expect(main).toContain('openSourcePreview(target.sourceDocumentId, fact)')
    expect(panel).toContain('这些特性当前不会自动修改 BOM 物料行')
    expect(panel).toContain('onOpenEvidence(attribute.evidence!)')
    expect(styles).toContain('.qq-technical-context-summary:focus-visible')
  })

  it('explains source evidence review and keeps empty source sections compact', () => {
    const configuration = readFileSync(join(root, 'product-configuration.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(configuration).toContain('资料是证据，候选是建议值，确认后的产品特征才是生效配置。')
    expect(configuration).toContain('className="qq-source-flow"')
    expect(configuration).toContain('className="qq-source-empty"')
    expect(configuration).toContain('sourceStatusLabel')
    expect(configuration).toContain('factSourceLabel')
    expect(styles).toMatch(/\.qq-config-table-card\s*\{[^}]*flex:\s*0 0 auto;/s)
    expect(styles).toMatch(/\.qq-source-empty\s*\{[^}]*min-height:\s*82px;/s)
    expect(styles).toContain('.qq-source-flow-step')
    expect(styles).toContain('.qq-source-table-scroll')
    expect(styles).toContain('.qq-config-table-scroll')
  })

  it('reads action results from the host bridge and submits the current project revision', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const libraryMain = readFileSync(join(root, '..', '..', 'super-bom-library', 'src', 'main.tsx'), 'utf8')

    expect(main).toContain("objectValue(response['result'])")
    expect(libraryMain).toContain("objectValue(response['result'])")
    expect(main).toContain("expectedRevision: numberValue(detail['revision'])")
    expect(main).toContain('actionErrorMessage(result, locale, t.error)')
  })

  it('uses one clickable workflow Steps navigation instead of duplicate content Tabs', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).not.toContain('<Tabs')
    expect(main).not.toContain('TabsList')
    expect(main).not.toContain('TabsTrigger')
    expect(main).toContain('className="qq-step-number shrink-0"')
    expect(main).toContain('data-current={current}')
    expect(main).toContain('data-view-active={selected}')
    expect(main).toContain("complete ? <Icon icon={Tick02Icon} size={14}/> : index + 1")
    expect(main).toContain('current ? <Badge className="qq-step-state"')
    expect(main).toContain('onClick={() => onSelect(stage.key)}')
    expect(main).toContain('className="qq-step h-auto hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"')
    expect(styles).toContain('.qq-step-number')
    expect(styles).toContain('.qq-step-copy strong')
    expect(styles).toContain('.qq-step-copy small')
    expect(styles).toContain("box-shadow: 0 1px 2px")
    expect(styles).toMatch(/\.qq-stages\s*\{[^}]*flex:\s*0 0 78px;/s)
    expect(styles).toMatch(/\.qq-stages\s*\{[^}]*grid-template-columns:\s*repeat\(6, minmax\(0, 1fr\)\);/s)
    expect(styles).toMatch(/\.qq-stages\s*\{[^}]*min-height:\s*78px;/s)
    expect(styles).toMatch(/\.qq-stages\s*\{[^}]*overflow-y:\s*hidden;/s)
    expect(styles).toContain('.qq-stages::-webkit-scrollbar')
    expect(styles).toMatch(/\.qq-step\[data-slot='button'\]\s*\{[^}]*height:\s*auto;[^}]*min-height:\s*0;/s)
    expect(styles).not.toContain(".qq-step[data-slot='button']:hover {\n  border-color: var(--xui-color-border, #e5e7eb);\n  background: var(--xui-color-accent")
    expect(styles).toContain(".qq-step[data-view-active='true']")
    expect(styles).toMatch(/\.qq-body\s*\{[^}]*flex:\s*1 1 0%;[^}]*overflow:\s*hidden;/s)
    expect(styles).toMatch(/\.qq-body\s*\{[^}]*display:\s*flex;/s)
    expect(main).not.toContain('className="qq-list"')
    expect(styles).toMatch(/\.qq-scroll\s*\{[^}]*flex:\s*1 1 0%;[^}]*height:\s*auto;/s)
    expect(styles).not.toContain('.qq-tabs')
  })

  it('shows the selected PBOM handoff and only advances after technical BOM generation succeeds', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).toContain('function hasSelectedPbom')
    expect(main).toContain("detail?.['selectedPbomRootId']")
    expect(main).toContain("selectedCandidate?.['localRootId']")
    expect(main).toContain('className="qq-pbom-next"')
    expect(main).toContain('const succeeded = await runAction')
    expect(main).toContain("if (succeeded) setStep('technical')")
    expect(styles).toContain('.qq-pbom-next-copy')
  })

  it('keeps project actions global and workflow actions inside their owning stages', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const quotationStage = readFileSync(join(root, 'quotation-stage.tsx'), 'utf8')
    const header = main.slice(main.indexOf('className="qq-bar"'), main.indexOf('<StageStrip'))

    expect(header).toContain('t.newProject')
    expect(header).toContain('t.copyProject')
    expect(header).toContain('t.refresh')
    expect(header).not.toContain('t.matchPbom')
    expect(header).not.toContain('t.generate')
    expect(header).not.toContain('t.lockTechnical')
    expect(header).not.toContain('t.download')
    expect(main).toContain('disabled={busy || pbomWorkflowLocked} onClick={() => void onMatchPbom()}')
    expect(main).toContain('onClick={onLockTechnicalBom}')
    expect(main).toContain('onClick={onLockCosting}')
    expect(main).not.toContain('onClick={() => void onCreateQuotation()}')
    expect(main).toContain('automaticQuotationAttemptRef')
    expect(main).toContain('void createQuotationRevision()')
    expect(quotationStage).toContain('onClick={() => void onDownload()}')
  })

  it('synchronizes the selected quotation project into the assistant request context', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')

    expect(main).toContain('ASSISTANT_CONTEXT_SET_COMMAND')
    expect(main).toContain('XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE')
    expect(main).toContain("const QUICK_QUOTATION_ASSISTANT_CONTEXT_KEY = 'quickQuotation'")
    expect(main).toContain("context: { projectId }")
    expect(main).toContain("clear: true")
  })

  it('starts the material-price Agent review from one workbench button and refreshes forwarded results', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const panel = readFileSync(join(root, 'material-price-review.tsx'), 'utf8')
    const messages = readFileSync(join(root, 'material-price-review.i18n.ts'), 'utf8')

    expect(panel).toContain('t.runAgentReview')
    expect(panel).toContain('onRunAgentReview')
    expect(main).toContain('ASSISTANT_CHAT_SEND_MESSAGE_COMMAND')
    expect(main).toContain("followUpMode: 'queue'")
    expect(main).toContain("message.type === 'hostEvent'")
    expect(main).toContain('refreshFromHost?.()')
    expect(messages).toContain('bom_get_quick_quote_price_match_context')
    expect(messages).toContain('bom_submit_quick_quote_price_judgement')
    expect(messages).toContain('严禁替用户确认价格条件')
    expect(messages).not.toContain('evidenceSummary')
  })

  it('shows filterable candidate provenance with accessible semantic tooltips', () => {
    const panel = readFileSync(join(root, 'material-price-review.tsx'), 'utf8')
    const messages = readFileSync(join(root, 'material-price-review.i18n.ts'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(panel).toContain("type SourceFilter = 'all' | 'knowledgebase_vector' | 'catalog_lexical' | 'hybrid'")
    expect(panel).toContain('<TooltipTrigger asChild>')
    expect(panel).toContain('tabIndex={0}')
    expect(panel).toContain('t.knowledgebaseRecallTooltip')
    expect(panel).toContain('t.catalogRecallTooltip')
    expect(panel).toContain('t.ontologyValidatedTooltip')
    expect(panel).toContain('t.priceListEligibleTooltip')
    expect(messages).toContain('该标签表示校验结果，不表示召回来源')
    expect(messages).toContain('币种、有效期、计价单位和 MOQ 不匹配时仅作风险提示')
    expect(styles).toContain('.qq-price-provenance-badge')
    expect(styles).toContain('.qq-price-provenance-tooltip')
    expect(styles).toContain('.qq-price-review-filters')
  })

  it('separates copying a project from continuing a locked quotation revision', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const configuration = readFileSync(join(root, 'product-configuration.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).toContain("executeAction('copy_quick_quotation_project'")
    expect(main).toContain("runAction('create_quick_quotation_project_revision'")
    expect(main).toContain('className="qq-project-locked-banner"')
    expect(main).toContain('t.copyExcludes')
    expect(main).toContain('readOnly={projectClosed}')
    expect(configuration).toContain("project_copy: '继承自项目'")
    expect(configuration).toContain('disabled={busy || readOnly}')
    expect(styles).toContain('.qq-project-locked-banner')
    expect(styles).toContain('.qq-copy-scope')
  })

  it('implements the explicit Technical BOM to costing handoff and editable costing assumptions', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const costingDialog = readFileSync(join(root, 'costing-setup-dialog.tsx'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).toContain("stringValue(technical['status']) === 'draft'")
    expect(main).toContain("stringValue(technical['status']) === 'validated'")
    expect(main).toContain("next: 'costing'")
    expect(main).toContain('<CostingSetupDialog')
    expect(costingDialog).toContain("assumptionsJson: JSON.stringify(assumptions)")
    expect(costingDialog).toContain("manualUnitPricesJson: JSON.stringify(prices)")
    expect(main).toContain('t.pricingGuidance')
    expect(main).toContain('t.costingBlocked')
    expect(main).toContain("executeAction('preview_costing_revision'")
    expect(costingDialog).toContain('className="qq-costing-dialog"')
    expect(costingDialog).toContain('t.matchedPrice')
    expect(costingDialog).toContain('t.manualOverride')
    expect(costingDialog).toContain('t.effectivePrice')
    expect(costingDialog).toContain('priceListName')
    expect(costingDialog).toContain('aria-live="polite"')
    expect(costingDialog).not.toContain('exchangeRate')
    expect(styles).toContain('.qq-costing-summary')
    expect(styles).toMatch(/\.qq-costing-dialog\[data-slot='dialog-content'\]\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*width:\s*min\(1180px,[^}]*max-height:[^}]*overflow:\s*hidden;/s)
    expect(styles).toMatch(/\.qq-costing-dialog-scroll\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/s)
    expect(styles).toMatch(/\.qq-costing-dialog\s*>\s*\[data-slot='dialog-footer'\][^{]*\{[^}]*flex:\s*0 0 auto;/s)
    expect(styles).toContain('.qq-costing-price-table')
  })

  it('defaults the first recalled analog without making review confirmation a workflow gate', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const panel = readFileSync(join(root, 'material-price-review.tsx'), 'utf8')
    const messages = readFileSync(join(root, 'material-price-review.i18n.ts'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).toContain("costing: '报价审核'")
    expect(main).toContain('实时合计已包含默认暂估选择')
    expect(panel).toContain("candidate['isDefaultProvisional'] === true")
    expect(panel).toContain("candidate['belowReviewThreshold'] === true")
    expect(panel).toContain("confirmationMode")
    expect(messages).toContain('低匹配度和本体冲突只作风险提示，不阻断正式报价')
    expect(messages).toContain('无需额外确认')
    expect(styles).toContain(".qq-price-candidate[data-selected='true']")
    expect(styles).toContain('.qq-price-risk-note')
  })

  it('supports audited Technical BOM line CRUD and locked-revision adjustment', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')

    expect(main).toContain("runAction('add_technical_bom_line'")
    expect(main).toContain("runAction('update_technical_bom_line'")
    expect(main).toContain("runAction('delete_technical_bom_line'")
    expect(main).toContain("runAction('reorder_technical_bom_lines'")
    expect(main).toContain("runAction('create_technical_bom_adjustment_revision'")
    expect(main).toContain('t.deleteLineDescription')
    expect(main).toContain('t.adjustmentDescription')
    expect(main).toContain('AlertDialog')
    expect(main).toContain('t.addLineBelow')
    expect(main).toContain('<Icon icon={GripVerticalIcon}')
  })

  it('renders distinct quotation-review and immutable-output stages around the Quick Quotation workbook', () => {
    const main = readFileSync(join(root, 'main.tsx'), 'utf8')
    const quotationStage = readFileSync(join(root, 'quotation-stage.tsx'), 'utf8')
    const workbook = readFileSync(join(root, 'quick-quotation-workbook.tsx'), 'utf8')
    const build = readFileSync(join(root, '..', '..', 'build-apps.mjs'), 'utf8')
    const styles = readFileSync(join(root, '..', 'component.css'), 'utf8')

    expect(main).toContain("import { QuotationStage } from './quotation-stage'")
    expect(main).toContain("mode={tab === 'locked' ? 'locked' : 'version'}")
    expect(main).toContain('createQuickQuotationWorkbookModel(detail, locale)')
    expect(main).toContain("numberValue(line['materialCost'])")
    expect(main).toContain("numberValue(line['scrapCost'])")
    expect(main).not.toContain("const quotationLines = arrayObjects(costing?.['lines'])")
    expect(quotationStage).toContain("mode: 'version' | 'locked'")
    expect(quotationStage).toContain('Lock as official output')
    expect(quotationStage).toContain('正式锁定输出')
    expect(quotationStage).toContain('<QuickQuotationWorkbook model={data.model} locale={locale}/>')
    expect(workbook).toContain("@univerjs/preset-sheets-core/lib/index.css")
    expect(workbook).toContain('createQuickQuotationWorkbookData')
    expect(workbook).toContain('getWorkbookPermission().setReadOnly()')
    expect(workbook).toContain('getWorksheetPermission()')
    expect(workbook).toContain('univer.dispose()')
    expect(workbook).toContain("[labels.manufacturingCost, model.summary.manufacturingCost")
    expect(workbook).toContain("[labels.grossMarginAmount, model.summary.grossMarginAmount")
    expect(styles).toContain('.qq-scroll-workbook')
    expect(styles).toContain('.qq-quotation-workbook-shell')
    expect(build).toContain("bundleShadcnStyles('quick-quotation', quickQuotationComponent?.cssText ?? '')")
  })
})

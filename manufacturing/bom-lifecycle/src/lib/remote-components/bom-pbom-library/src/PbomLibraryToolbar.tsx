import * as React from 'react'
import {
  Alert02Icon,
  ArrowDown01Icon,
  Link02Icon,
  MoreHorizontalIcon,
  SaveIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue
} from '@xpert-ai/plugin-shadcn-ui'
import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { PBOM_LIBRARY_ICON } from '../../../ui/module-icons'
import { stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { PbomRevisionSelector } from './PbomRevisionSelector'
import { createPbomLibraryI18n } from './i18n'
import { type PbomSection, type PbomTab } from './location'

type I18n = ReturnType<typeof createPbomLibraryI18n>

export function PbomLibraryHeader({ readOnly, i18n, section, documentImports, busy, onSection, onImportPackage, onUpload, onTemplate, onSync, onIndex }: {
  i18n: I18n
  readOnly?: boolean
  section: PbomSection
  documentImports: React.ReactNode
  busy: boolean
  onSection: (section: PbomSection) => void
  onImportPackage: () => void
  onUpload: () => void
  onTemplate: () => void
  onSync: () => void
  onIndex: () => void
}) {
  const { t } = i18n
  const sections = [{ key: 'overview', label: t('toolbar.overview') }, { key: 'library', label: t('toolbar.library') }] as const
  return <header className="pbom-library-header" data-testid="pbom-library-header">
    <div className="pbom-library-identity flex min-w-0 items-center gap-2" title={t('toolbar.description')}>
      <ModuleIdentityIcon icon={PBOM_LIBRARY_ICON}/>
      <h1 className="truncate text-lg font-semibold tracking-tight" aria-label={t('toolbar.title')}><span className="pbom-library-title-full">{t('toolbar.title')}</span><span className="pbom-library-title-short" aria-hidden="true">{t('toolbar.titleShort')}</span></h1>
    </div>
    <nav className="pbom-section-tabs" aria-label={t('toolbar.pages')}>
      {sections.map(item => <Button key={item.key} variant="ghost" className="pbom-bom-tab" aria-current={section === item.key ? 'page' : undefined} onClick={() => onSection(item.key)}>{item.label}</Button>)}
    </nav>
    <div className="pbom-section-tabs-compact"><Select value={section} onValueChange={value => { const target = sections.find(item => item.key === value); if (target) onSection(target.key) }}>
      <SelectTrigger className="h-9 w-full" aria-label={t('toolbar.pages')}><SelectValue/></SelectTrigger>
      <SelectContent>{sections.map(item => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent>
    </Select></div>
    {readOnly ? <Badge variant="outline">{i18n.locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge> : <div className="pbom-global-actions" role="group" aria-label={t('toolbar.global')}>
      <DropdownMenu><DropdownMenuTrigger asChild>
        <Button variant="outline" className="pbom-global-action" title={t('toolbar.import')} aria-label={t('toolbar.import')}>
          <Icon icon={Upload01Icon} className="size-4" aria-hidden="true"/><span className="pbom-global-action-label">{t('toolbar.import')}</span><Icon icon={ArrowDown01Icon} className="pbom-global-action-label size-3.5" aria-hidden="true"/>
        </Button>
      </DropdownMenuTrigger><DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onImportPackage}>{t('toolbar.importPackage')}</DropdownMenuItem>
        <DropdownMenuItem onClick={onUpload}>{t('toolbar.upload')}</DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuItem onClick={onTemplate}>{t('toolbar.template')}</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
      {documentImports}
      <DropdownMenu><DropdownMenuTrigger asChild>
        <Button variant="ghost" className="pbom-global-action" title={t('toolbar.manage')} aria-label={t('toolbar.manage')}>
          <Icon icon={MoreHorizontalIcon} className="size-4" aria-hidden="true"/><span className="pbom-global-action-label">{t('toolbar.manage')}</span>
        </Button>
      </DropdownMenuTrigger><DropdownMenuContent align="end">
        <DropdownMenuItem disabled={busy} onClick={onSync}>{t('toolbar.sync')}</DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onClick={onIndex}>{t('toolbar.index')}</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
    </div>}
  </header>
}

export function PbomContentBar({ readOnly, root, i18n, modelReady, tab, editing, busy, onSelect, onTab, onSave, onRefresh, onExport, onModel, onRebind, onStatus }: {
  readOnly?: boolean
  root?: JsonObject
  i18n: I18n
  modelReady: boolean
  tab: PbomTab
  editing: { count: number; saving: boolean }
  busy: boolean
  onSelect: (id: string) => void
  onTab: (tab: PbomTab) => void
  onSave: () => void
  onRefresh: () => void
  onExport: () => void
  onModel: () => void
  onRebind: () => void
  onStatus: () => void
}) {
  const { t } = i18n
  const tabs = [
    { key: 'structure', label: t('toolbar.structure') },
    { key: 'features', label: t('toolbar.features') },
    { key: 'source', label: t('toolbar.source') },
    { key: 'match', label: t('toolbar.match') }
  ] as const
  const status = stringValue(root?.['status'])
  const statusLabel = status === 'active' ? t('toolbar.active') : status === 'draft' ? t('toolbar.draft') : status === 'inactive' ? t('toolbar.inactive') : status
  const model = `${stringValue(root?.['productFamily'])} / ${stringValue(root?.['superBomVersion'])}`
  const saveLabel = editing.saving ? t('feature.saving') : t('feature.save')
  const saveHint = !editing.saving && (tab !== 'features' || !editing.count) ? t('toolbar.revisionHint') : saveLabel
  const saveHintId = React.useId()
  return <div className="pbom-content-bar" role="region" aria-label={t('toolbar.current')} data-testid="pbom-content-bar">
    <div className="pbom-current-selector">{<PbomRevisionSelector compact root={root} onSelect={onSelect}/>}</div>
    {root && !readOnly && <>
      <Badge variant="outline" className="pbom-current-status">{statusLabel}</Badge>
      <Button variant="ghost" className="pbom-model-link" disabled={!stringValue(root['superBomVersionId'])} title={`${t('toolbar.model')}：${model}${modelReady ? '' : ` · ${t('toolbar.checkModel')}`}`} aria-label={`${t('toolbar.model')}：${model}`} onClick={onModel}>
        <Icon icon={Link02Icon} className="size-4 shrink-0" aria-hidden="true"/><span className="truncate">{model}</span>
        {!modelReady && <Icon icon={Alert02Icon} className="size-3.5 shrink-0 text-amber-600" aria-label={t('toolbar.checkModel')}/>}
      </Button>
    </>}
    <nav className="pbom-bom-tabs" aria-label={t('toolbar.tabs')}>
      {tabs.map(item => <Button key={item.key} variant="ghost" className="pbom-bom-tab" aria-current={tab === item.key ? 'page' : undefined} disabled={!root} onClick={() => onTab(item.key)}>{item.label}</Button>)}
    </nav>
    <div className="pbom-bom-tabs-compact">
      <Select value={tab} disabled={!root} onValueChange={value => { const target = tabs.find(item => item.key === value); if (target) onTab(target.key) }}>
        <SelectTrigger aria-label={t('toolbar.tabs')} className="h-9 w-full"><SelectValue/></SelectTrigger>
        <SelectContent>{tabs.map(item => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
    {readOnly ? <Button variant="ghost" disabled={busy} onClick={onRefresh}>{t('toolbar.refresh')}</Button> : <div className="pbom-current-actions" role="group" aria-label={t('toolbar.actions')}>
      <span className="inline-flex shrink-0" title={saveHint}><Button className="pbom-save-action" aria-label={saveLabel} aria-describedby={saveHintId} disabled={!root || !editing.count || editing.saving || tab !== 'features'} onClick={onSave}>
        <Icon icon={SaveIcon} className="size-4 shrink-0" aria-hidden="true"/><span className="pbom-save-label">{saveLabel}</span>
        {editing.count > 0 && <span className="pbom-save-count" aria-label={t('toolbar.pending', { count: editing.count })}>{editing.count}</span>}
      </Button></span><span id={saveHintId} className="sr-only">{saveHint}</span>
      <DropdownMenu><DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 w-9 shrink-0" size="icon" disabled={!root} title={t('toolbar.actions')} aria-label={t('toolbar.actions')}><Icon icon={MoreHorizontalIcon} className="size-4" aria-hidden="true"/></Button>
      </DropdownMenuTrigger><DropdownMenuContent align="end">
        <DropdownMenuItem disabled={busy} onClick={onRefresh}>{t('toolbar.refresh')}</DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onClick={onExport}>{t('toolbar.export')}</DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuItem disabled={!stringValue(root?.['superBomVersionId'])} onClick={onModel}>{t('toolbar.model')}</DropdownMenuItem>
        <DropdownMenuItem disabled={status === 'draft'} onClick={onRebind}>{t('toolbar.rebind')}</DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuItem disabled={status === 'draft' || busy} onClick={onStatus}>{status === 'active' ? t('toolbar.disable') : t('toolbar.enable')}</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
    </div>}
  </div>
}

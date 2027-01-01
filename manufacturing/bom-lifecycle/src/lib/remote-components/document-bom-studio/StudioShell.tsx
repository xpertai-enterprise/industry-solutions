import { ModuleIdentityIcon } from '../shared/module-identity-icon'
import { DOCUMENT_STUDIO_ICONS } from '../../ui/module-icons'
import { DocumentCaseStatus } from './DocumentCaseStatus'
import * as React from 'react'
import { ArrowLeft02Icon, RefreshCwIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Tabs, TabsList, TabsTrigger } from '@xpert-ai/plugin-shadcn-ui'
import { StudioSplitPane } from '../studio/StudioSplitPane'
import type { StudioSnapshot } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'

export function StudioShell({ snapshot, i18n, selection, actions, editor, preview, footer, onBack, onRefresh, flowButton, surface, onSurfaceChange, changeReview = false, fullWidth = false }: {
  changeReview?: boolean; fullWidth?: boolean;
  surface: 'editor' | 'preview'; onSurfaceChange: (surface: 'editor' | 'preview') => void;
  snapshot: Pick<StudioSnapshot, 'mode' | 'blueprint' | 'case'>; i18n: StudioI18n; selection: React.ReactNode; actions?: React.ReactNode; editor: React.ReactNode; preview: React.ReactNode;
  footer: React.ReactNode; onBack?: () => void; onRefresh: () => void; flowButton: React.ReactNode
}) {
  return <main className="document-studio flex h-dvh min-h-0 min-w-0 flex-col bg-background text-foreground" data-testid="document-bom-studio" data-matching={fullWidth || undefined}>
    <header className="studio-context-bar flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-2" data-testid="studio-context-bar">
      <div className="flex shrink-0 items-center gap-2" title={i18n.localize(snapshot.blueprint.description)}><ModuleIdentityIcon icon={DOCUMENT_STUDIO_ICONS[snapshot.blueprint.kind]} /><h1 className="text-base font-semibold tracking-tight">{i18n.localize(snapshot.blueprint.title)}</h1></div>
      {flowButton}
      <div className="flex min-w-0 max-w-full flex-auto flex-wrap items-center gap-2">{selection}</div>
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
        {actions}
        <div className="flex shrink-0 items-center gap-1.5">
          <DocumentCaseStatus snapshot={snapshot} i18n={i18n} />
          <span className="text-xs text-muted-foreground">R{snapshot.case.revision}</span>
          <Button variant="ghost" size="icon" className="size-8" title={i18n.t('refresh')} aria-label={i18n.t('refresh')} onClick={onRefresh}><Icon icon={RefreshCwIcon} className="size-4" /></Button>
          {onBack && <Button variant="ghost" size="icon" className="size-8" title={i18n.t('back')} aria-label={i18n.t('back')} onClick={onBack}><Icon icon={ArrowLeft02Icon} className="size-4" /></Button>}
        </div>
      </div>
    </header>
    <div className="studio-body flex min-h-0 flex-1 flex-col px-5 pb-4 pt-3" data-mobile-surface={surface}>
      {!fullWidth && <Tabs value={surface} onValueChange={(value) => { if (value === 'editor' || value === 'preview') onSurfaceChange(value) }} className="studio-mobile-switch mb-2 shrink-0 self-end"><TabsList><TabsTrigger value="editor">{i18n.t('editor')}</TabsTrigger><TabsTrigger value="preview">{i18n.t('previewPane')}</TabsTrigger></TabsList></Tabs>}
      {fullWidth ? <div className="flex h-full min-h-0 min-w-0 flex-col">{editor}</div> : <StudioSplitPane viewportBound initialEditorWidth={changeReview ? 72 : 58} ariaLabel={i18n.t('resize')} resetTitle={i18n.t('reset')}
        left={<div className="studio-editor flex min-h-0 min-w-0 flex-col pr-0 md:pr-4">{editor}</div>}
        right={<div className="studio-preview flex h-full min-h-0 min-w-0 flex-col">{preview}</div>} />}
    </div>
    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t bg-background px-5 py-3" data-testid="studio-footer">{footer}</footer>
  </main>
}

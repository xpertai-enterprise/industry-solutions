import * as React from 'react'
import { ArrowDown01Icon, BoxesIcon, ExternalLinkIcon, FileSearchIcon, InfoIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'
import {
  technicalContextViewModel,
  type TechnicalContextAttributeView,
  type TechnicalContextEvidenceTarget
} from './technical-context-model'

const MESSAGES = defineRemoteMessages({
  'en-US': {
    title: 'Technical context / component characteristics',
    description: 'Frozen with this Technical BOM revision for engineering reference.',
    source: 'sources', component: 'components', attribute: 'component attributes', supplemental: 'supplemental',
    referenceOnly: 'Reference only: these characteristics do not automatically modify BOM material lines.',
    supplementalTitle: 'Supplemental technical attributes',
    supplementalDescription: 'Validated root attributes without a FeatureBinding. They are not product configuration facts.',
    attributeCode: 'Attribute', value: 'Value', status: 'Status', confidence: 'Confidence', evidence: 'Evidence',
    viewEvidence: 'View evidence', empty: 'No validated component or supplemental characteristics were captured for this revision.',
    excluded: 'Excluded from the effective snapshot', unvalidated: 'unvalidated', rejected: 'rejected',
    validated: 'Validated', confirmed: 'Confirmed'
  },
  'zh-Hans': {
    title: '技术上下文 / 组件特性',
    description: '随当前技术 BOM 修订固化，供技术审核参考。',
    source: '份资料', component: '个组件', attribute: '条组件属性', supplemental: '条补充属性',
    referenceOnly: '仅供技术参考：这些特性当前不会自动修改 BOM 物料行。',
    supplementalTitle: '补充技术属性',
    supplementalDescription: '已验证但未配置 FeatureBinding 的根级属性，不属于产品配置事实。',
    attributeCode: '属性', value: '值', status: '状态', confidence: '置信度', evidence: '证据',
    viewEvidence: '查看证据', empty: '当前修订未捕获到已验证的组件特性或补充属性。',
    excluded: '未进入有效快照', unvalidated: '条未验证', rejected: '条已拒绝',
    validated: '已验证', confirmed: '已确认'
  }
})

export function TechnicalContextPanel({ snapshot, locale, busy, onOpenEvidence }: {
  snapshot?: unknown
  locale: RemoteLocale
  busy: boolean
  onOpenEvidence: (target: TechnicalContextEvidenceTarget) => void | Promise<void>
}) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const model = React.useMemo(() => technicalContextViewModel(snapshot), [snapshot])
  const hasContent = model.componentAttributeCount + model.supplementalAttributeCount > 0
  return <details className="qq-technical-context">
    <summary className="qq-technical-context-summary">
      <span className="qq-technical-context-icon" aria-hidden="true"><Icon icon={BoxesIcon} size={17}/></span>
      <span className="qq-technical-context-title"><strong>{t.title}</strong><small>{t.description}</small></span>
      <span className="qq-technical-context-metrics" aria-label={`${model.sourceCount} ${t.source}, ${model.componentCount} ${t.component}, ${model.componentAttributeCount} ${t.attribute}, ${model.supplementalAttributeCount} ${t.supplemental}`}>
        <Badge variant="secondary">{model.sourceCount} {t.source}</Badge>
        <Badge variant="secondary">{model.componentCount} {t.component}</Badge>
        <Badge variant="outline">{model.componentAttributeCount} {t.attribute}</Badge>
        <Badge variant="outline">{model.supplementalAttributeCount} {t.supplemental}</Badge>
      </span>
      <Icon icon={ArrowDown01Icon} className="qq-technical-context-chevron" size={17} aria-hidden="true"/>
    </summary>
    <div className="qq-technical-context-body">
      <div className="qq-technical-context-note"><Icon icon={InfoIcon} size={15}/><span>{t.referenceOnly}</span></div>
      {!hasContent ? <div className="qq-technical-context-empty"><Icon icon={FileSearchIcon} size={23}/><span>{t.empty}</span></div> : null}
      {model.components.map((component) => <section className="qq-technical-component" key={`${component.sourceDocumentId}:${component.componentPath}`}>
        <header><strong>{component.componentPath}</strong><Badge variant="outline">{component.attributes.length}</Badge><code>{component.sourceDocumentId}</code></header>
        <CharacteristicTable attributes={component.attributes} locale={locale} busy={busy} onOpenEvidence={onOpenEvidence}/>
      </section>)}
      {model.supplementalAttributes.length > 0 ? <section className="qq-technical-component qq-technical-supplemental">
        <header><span><strong>{t.supplementalTitle}</strong><small>{t.supplementalDescription}</small></span><Badge variant="outline">{model.supplementalAttributes.length}</Badge></header>
        <CharacteristicTable attributes={model.supplementalAttributes} locale={locale} busy={busy} onOpenEvidence={onOpenEvidence}/>
      </section> : null}
      {model.excludedUnvalidatedCount + model.excludedRejectedCount > 0 ? <p className="qq-technical-context-excluded">
        {t.excluded}: {model.excludedUnvalidatedCount} {t.unvalidated} · {model.excludedRejectedCount} {t.rejected}
      </p> : null}
    </div>
  </details>
}

function CharacteristicTable({ attributes, locale, busy, onOpenEvidence }: {
  attributes: TechnicalContextAttributeView[]
  locale: RemoteLocale
  busy: boolean
  onOpenEvidence: (target: TechnicalContextEvidenceTarget) => void | Promise<void>
}) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  return <div className="qq-technical-context-table"><Table variant="sm"><TableHeader><TableRow>
    <TableHead>{t.attributeCode}</TableHead><TableHead>{t.value}</TableHead><TableHead>{t.status}</TableHead><TableHead>{t.confidence}</TableHead><TableHead>{t.evidence}</TableHead>
  </TableRow></TableHeader><TableBody>{attributes.map((attribute) => <TableRow key={attribute.id}>
    <TableCell><code>{attribute.attributeCode}</code></TableCell>
    <TableCell><strong>{attribute.displayValue || '—'}</strong>{attribute.unit ? <span className="qq-technical-context-unit">{attribute.unit}</span> : null}</TableCell>
    <TableCell><Badge variant="outline">{attribute.status === 'confirmed' ? t.confirmed : attribute.status === 'validated' ? t.validated : attribute.status}</Badge></TableCell>
    <TableCell className="tabular-nums">{attribute.confidence === undefined ? '—' : `${(attribute.confidence * 100).toFixed(1)}%`}</TableCell>
    <TableCell>{attribute.evidence ? <Button size="sm" variant="ghost" className="qq-evidence-button" disabled={busy} onClick={() => void onOpenEvidence(attribute.evidence!)}><Icon icon={ExternalLinkIcon} size={14}/>{t.viewEvidence}</Button> : '—'}</TableCell>
  </TableRow>)}</TableBody></Table></div>
}

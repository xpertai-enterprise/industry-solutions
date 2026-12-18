import * as React from 'react'
import {
  Alert02Icon,
  ArrowRight02Icon,
  CheckmarkCircle02Icon,
  FileSpreadsheetIcon,
  ShieldCheckIcon,
  TrendingUpIcon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@xpert-ai/shadcn-ui'
import { booleanValue, numberValue, stringValue } from './bridge'
import type { Batch, ExecutionReference, ExceptionCase, JsonObject, Locale, Run, Totals } from './types'
import { ExecutionDot, ExecutionList } from './execution-records'
import { executionFrom } from './model'
import { executionText } from './execution-i18n'
import { dateTime, money, SeverityBadge, StatusBadge } from './ui-helpers'

export function OverviewView(props: {
  locale: Locale
  batch: Batch
  totals: Totals
  sourceReadiness: Record<string, JsonObject>
  exceptions: ExceptionCase[]
  audit: JsonObject[]
  runs: Run[]
  onOpenException: (id: string) => void
  onImport: () => void
  onOpenExecution: (execution: ExecutionReference) => void
}) {
  const zh = props.locale === 'zh-Hans'
  const completion = props.totals.invoiceCount
    ? Math.round((props.totals.matchedCount / props.totals.invoiceCount) * 100)
    : 0
  const readySourceCount = SOURCE_ROLES.filter(({ key }) =>
    booleanValue(props.sourceReadiness[key]?.['ready'])
  ).length
  const goldenRowCount = numberValue(props.sourceReadiness['golden_tax']?.['rowCount'])
  const visibleExceptions = props.exceptions.slice(0, 4)
  const visibleAudit = props.audit.slice(0, 5)
  return (
    <div className="sr-stack sr-overview">
      <section className="sr-kpi-grid" aria-label={zh ? '对账指标' : 'Reconciliation KPIs'}>
        <Kpi icon={<Icon icon={FileSpreadsheetIcon} />} label={zh ? 'SAP 含税销售额' : 'SAP gross sales'} value={money(props.totals.sapGross, props.locale)} hint={`${props.totals.invoiceCount} ${zh ? '张发票' : 'invoices'}`} />
        <Kpi icon={<Icon icon={ShieldCheckIcon} />} label={zh ? '金税含税销售额' : 'Golden Tax gross sales'} value={money(props.totals.goldenGross, props.locale)} hint={goldenRowCount ? `${goldenRowCount} ${zh ? '行明细' : 'rows'}` : (zh ? '已导入金税明细' : 'Golden Tax imported')} />
        <Kpi icon={<Icon icon={Alert02Icon} />} tone={Math.abs(props.totals.differenceGross) > 0.01 ? 'danger' : 'success'} label={zh ? '待核差异' : 'Unreconciled difference'} value={money(props.totals.differenceGross, props.locale)} hint={zh ? `${props.totals.exceptionCount} 项待处理 · ${props.totals.blockingCount} 项阻断` : `${props.totals.exceptionCount} open · ${props.totals.blockingCount} blocking`} />
        <Kpi icon={<Icon icon={TrendingUpIcon} />} tone="success" label={zh ? '自动匹配率' : 'Automatic match rate'} value={`${completion}%`} hint={`${props.totals.matchedCount} / ${props.totals.invoiceCount} ${zh ? '张' : 'invoices'}`} />
      </section>

      <section className="sr-overview-grid" aria-label={zh ? '月结总览' : 'Period close overview'}>
        <Card className="sr-overview-card sr-overview-progress">
          <CardHeader className="sr-card-header">
            <div>
              <CardTitle>{zh ? '对账完成度' : 'Reconciliation completion'}</CardTitle>
              <p>{zh ? '从源数据到可封账结果的逐级收敛' : 'From source data to close-ready results'}</p>
            </div>
            <div><StatusBadge status={props.batch.status} locale={props.locale} /><ExecutionList locale={props.locale} runs={props.runs} onOpen={props.onOpenExecution} /></div>
          </CardHeader>
          <CardContent className="sr-overview-progress-content">
            <div className="sr-progress-line">
              <div><strong>{completion}%</strong><span>{zh ? `${props.totals.matchedCount} / ${props.totals.invoiceCount} 张自动匹配` : `${props.totals.matchedCount} / ${props.totals.invoiceCount} automatically matched`}</span></div>
              <div className="sr-progress-track"><span style={{ width: `${completion}%` }} /></div>
            </div>
            <div className="sr-stage-row">
              {['draft', 'validating', 'running', 'reviewing', 'sealed'].map((stage, index) => (
                <div key={stage} className={stageClass(props.batch.status, stage)}>
                  <span>{index + 1}</span>
                  <small>{stageLabel(stage, zh)}</small>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="sr-overview-card sr-overview-priority">
          <CardHeader className="sr-card-header">
            <div>
              <CardTitle>{zh ? '优先异常' : 'Priority exceptions'}</CardTitle>
              <p>{zh ? '按封账影响与风险排序' : 'Ranked by close impact and risk'}</p>
            </div>
            <Badge variant="outline">{props.totals.exceptionCount} {zh ? '项待处理' : 'open'}</Badge>
          </CardHeader>
          <CardContent className="sr-exception-cards">
            {visibleExceptions.length ? visibleExceptions.map((item) => (
              <button key={item.id} className="sr-exception-row" onClick={() => props.onOpenException(item.id)}>
                <SeverityBadge severity={item.severity} locale={props.locale} />
                <span><strong>{item.title}</strong><small>{item.reason}</small></span>
                <Icon icon={ArrowRight02Icon} />
              </button>
            )) : <div className="sr-quiet">{zh ? '暂无待处理异常' : 'No open exceptions'}</div>}
          </CardContent>
        </Card>

        <Card className="sr-overview-card sr-overview-sources">
          <CardHeader className="sr-card-header">
            <div>
              <CardTitle>{zh ? '源数据就绪度' : 'Source readiness'}</CardTitle>
              <p>{zh ? '文件、行数与校验状态集中核对' : 'Files, row counts and validation status'}</p>
            </div>
            <div className="sr-overview-header-actions">
              <Badge variant="outline">{readySourceCount} / {SOURCE_ROLES.length} {zh ? '已就绪' : 'ready'}</Badge>
              <Button variant="outline" size="sm" disabled={props.batch.status === 'sealed'} onClick={props.onImport}>{zh ? '管理导入' : 'Manage import'}</Button>
            </div>
          </CardHeader>
          <CardContent className="sr-source-list">
            {SOURCE_ROLES.map(({ key, zh: zhName, en }) => {
              const readiness = props.sourceReadiness[key] ?? {}
              const ready = booleanValue(readiness['ready'])
              return (
                <div key={key} className="sr-source-item">
                  <span className={ready ? 'sr-source-icon ready' : 'sr-source-icon'}>{ready ? <Icon icon={CheckmarkCircle02Icon} /> : <Icon icon={FileSpreadsheetIcon} />}</span>
                  <div>
                    <strong>{zh ? zhName : en}</strong>
                    <small>{stringValue(readiness['fileName']) || (ready ? (zh ? '已就绪' : 'Ready') : (zh ? '待导入' : 'Not imported'))}</small>
                  </div>
                  <Badge variant="outline">{ready ? `${numberValue(readiness['rowCount'])} ${zh ? '行' : 'rows'}` : (zh ? '缺失' : 'Missing')}</Badge>
                </div>
              )
            })}
          </CardContent>
        </Card>

        <Card className="sr-overview-card sr-overview-activity">
          <CardHeader className="sr-card-header">
            <div>
              <CardTitle>{zh ? '最近活动' : 'Recent activity'}</CardTitle>
              <p>{zh ? '本批次的运行与审计轨迹' : 'Run and audit trail for this batch'}</p>
            </div>
          </CardHeader>
          <CardContent className="sr-timeline">
            {visibleAudit.map((event, index) => (
              <div key={stringValue(event['id'])}>
                <ExecutionDot locale={props.locale} sequence={visibleAudit.length - index}
                  status={stringValue(event['action']) || 'recorded'} role={stringValue(event['summary']) || executionText(props.locale, 'audit')}
                  time={stringValue(event['createdAt'])} execution={executionFrom(event['execution'])} onOpen={props.onOpenExecution} />
                <div>
                  <strong>{stringValue(event['summary'])}</strong>
                  <small>{dateTime(stringValue(event['createdAt']), props.locale)}</small>
                </div>
              </div>
            ))}
            {!visibleAudit.length && <div className="sr-quiet">{zh ? '暂无审计事件' : 'No audit events'}</div>}
          </CardContent>
        </Card>
      </section>
    </div>
  )
}

function Kpi(props: { icon: React.ReactNode; label: string; value: string; hint: string; tone?: string }) {
  return (
    <Card className={`sr-kpi sr-overview-card ${props.tone ?? ''}`}>
      <CardContent>
        <span className="sr-kpi-icon">{props.icon}</span>
        <div><small>{props.label}</small><strong>{props.value}</strong><p>{props.hint}</p></div>
      </CardContent>
    </Card>
  )
}

function stageClass(current: string, stage: string) {
  const stages = ['draft', 'validating', 'running', 'reviewing', 'sealed']
  const currentIndex = stages.indexOf(current)
  const stageIndex = stages.indexOf(stage)
  return stageIndex < currentIndex ? 'done' : stageIndex === currentIndex ? 'current' : ''
}

function stageLabel(stage: string, zh: boolean) {
  const labels: Record<string, [string, string]> = {
    draft: ['资料', 'Sources'],
    validating: ['校验', 'Validate'],
    running: ['对账', 'Match'],
    reviewing: ['复核', 'Review'],
    sealed: ['封账', 'Seal']
  }
  return labels[stage]?.[zh ? 0 : 1] ?? stage
}

const SOURCE_ROLES = [
  { key: 'golden_tax', zh: '金税发票明细样例', en: 'Golden Tax invoices' },
  { key: 'sap_invoice', zh: 'SAP 销售发票', en: 'SAP invoices' },
  { key: 'customer_master', zh: '客户主数据样例', en: 'Customer master' },
  { key: 'material_master', zh: '物料/开票用户主数据', en: 'Material / invoice user master' }
]

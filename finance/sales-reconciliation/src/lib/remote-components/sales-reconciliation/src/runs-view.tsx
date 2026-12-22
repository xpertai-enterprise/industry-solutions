import * as React from 'react'
import { Download01Icon, RefreshCwIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@xpert-ai/shadcn-ui'
import type { Locale, Run, ExecutionReference } from './types'
import { ExecutionDot } from './execution-records'
import { executionText } from './execution-i18n'
import { dateTime, StatusBadge } from './ui-helpers'

export function RunsView(props: {
  locale: Locale
  runs: Run[]
  busy: boolean
  onRefresh: () => void
  onExport: (runId: string) => void
  onOpenExecution: (execution: ExecutionReference) => void
}) {
  const zh = props.locale === 'zh-Hans'
  return (
    <section className="sr-runs-section">
      <header className="sr-card-header border-b pb-4">
        <div>
          <CardTitle>{zh ? '运行记录' : 'Run history'}</CardTitle>
          <p>{zh ? '托管任务状态、阶段、进度与产出' : 'Managed job status, phase, progress and output'}</p>
        </div>
        <Button variant="outline" size="sm" disabled={props.busy} onClick={props.onRefresh}><Icon icon={RefreshCwIcon} />{zh ? '刷新' : 'Refresh'}</Button>
      </header>
      <div className="sr-table-scroll">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{zh ? '任务' : 'Run'}</TableHead>
              <TableHead>{zh ? '状态' : 'Status'}</TableHead>
              <TableHead>{zh ? '阶段' : 'Phase'}</TableHead>
              <TableHead>{zh ? '进度' : 'Progress'}</TableHead>
              <TableHead>{zh ? '开始' : 'Started'}</TableHead>
              <TableHead>{zh ? '结束' : 'Finished'}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {props.runs.map((run, index) => (
              <TableRow key={run.id}>
                <TableCell><div className="flex items-center gap-2"><ExecutionDot locale={props.locale} sequence={props.runs.length - index} status={run.status} role={executionText(props.locale, 'run')} time={run.startedAt ?? run.createdAt} execution={run.execution} onOpen={props.onOpenExecution} /><strong>{run.id.slice(0, 8)}</strong></div><small>{run.jobId?.slice(0, 26) ?? '—'}</small></TableCell>
                <TableCell><StatusBadge status={run.status} locale={props.locale} /></TableCell>
                <TableCell>{run.phase}</TableCell>
                <TableCell><div className="sr-run-progress"><span style={{ width: `${run.progress}%` }} /></div><small>{run.progress}%</small></TableCell>
                <TableCell>{dateTime(run.startedAt ?? run.createdAt, props.locale)}</TableCell>
                <TableCell>{dateTime(run.finishedAt, props.locale)}</TableCell>
                <TableCell><Button variant="ghost" size="sm" disabled={run.status !== 'success'} onClick={() => props.onExport(run.id)}><Icon icon={Download01Icon} />{zh ? '导出' : 'Export'}</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}

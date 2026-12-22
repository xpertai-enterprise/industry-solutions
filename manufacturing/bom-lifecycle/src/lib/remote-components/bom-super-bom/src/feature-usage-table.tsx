import * as React from 'react'
import { Delete02Icon, PencilIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import { stringValue } from '../../bom-lifecycle-flow/src/bridge'
import type { FeatureUsageRow } from './feature-usage-view'
import type { TreeI18n } from './tree-i18n'

export function FeatureUsageTable({ rows, editable, onEdit, onDelete, i18n: { t } }: {
  rows: FeatureUsageRow[]; editable: boolean; onEdit: (index: number) => void; onDelete: (index: number) => void; i18n: TreeI18n
}) {
  return <div className="min-w-0 overflow-x-auto"><Table className="table-fixed">
    <TableHeader><TableRow>
      <TableHead className="w-48">{t('usageSourceFeature')}</TableHead>
      <TableHead className="w-56">{t('usageTargetObject')}</TableHead>
      <TableHead className="w-48">{t('applicability')}</TableHead>
      <TableHead className="w-24">{t('usagePurpose')}</TableHead>
      <TableHead className="w-64">{t('usageRule')}</TableHead>
      <TableHead className="w-72">{t('usageEvidence')}</TableHead>
      {editable && <TableHead className="w-24">{t('actions')}</TableHead>}
    </TableRow></TableHeader>
    <TableBody>{rows.map(row => <TableRow key={stringValue(row.usage['key'])}>
      <TableCell className="whitespace-normal break-words align-top">
        <p className="font-medium">{row.sourceName}</p>
        <details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">{t('usageCodes')}</summary>
          <dl className="mt-2 grid gap-1 break-all">
            <dt>{t('usageCodes')}</dt><dd>{stringValue(row.usage['key'])}</dd>
            <dt>{t('usageSourceFeature')}</dt><dd>{stringValue(row.usage['sourceAssignmentRef'])}</dd>
            <dt>{t('usageTargetObject')}</dt><dd>{stringValue(row.usage['targetOwnerRef'])}</dd>
            {row.usage['targetParameterKey'] && <><dt>{t('targetParameter', { name: '' })}</dt><dd>{stringValue(row.usage['targetParameterKey'])}</dd></>}
          </dl>
        </details>
      </TableCell>
      <TableCell className="whitespace-normal break-words align-top"><p>{row.targetName}</p><p className="mt-1 text-xs text-muted-foreground">{row.scope}</p></TableCell>
      <TableCell className="whitespace-normal break-words align-top">{row.condition}</TableCell>
      <TableCell className="whitespace-normal break-words align-top">{row.purposes}</TableCell>
      <TableCell className="whitespace-normal break-words align-top">
        <Badge variant={row.executable ? 'secondary' : 'outline'}>{row.status}</Badge>
        <p className="mt-2">{row.rule}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{row.help}</p>
      </TableCell>
      <TableCell className="whitespace-normal break-words align-top">
        {row.evidence.length ? <div className="grid gap-3">{row.evidence.map(evidence => <div key={evidence.id}>
          <p>{evidence.name}</p>{evidence.locator && <p className="mt-1 text-xs text-muted-foreground">{evidence.locator}</p>}
          {evidence.missing && <p className="mt-1 text-xs text-destructive">{t('usageMissingEvidence')}</p>}
          {evidence.quote && <details className="mt-1 text-xs"><summary className="cursor-pointer text-muted-foreground">{t('usageOriginal')}</summary><p className="mt-2 whitespace-pre-wrap leading-5">{evidence.quote}</p></details>}
        </div>)}</div> : <p className="text-muted-foreground">{t('noUsageEvidence')}</p>}
      </TableCell>
      {editable && <TableCell className="align-top"><div className="flex">
        <Button variant="ghost" size="icon-sm" aria-label={`${t('usageEdit')} ${row.sourceName} · ${row.condition}`} onClick={() => onEdit(row.index)}><Icon icon={PencilIcon} className="size-4"/></Button>
        <Button variant="ghost" size="icon-sm" aria-label={`${t('remove')} ${row.sourceName} · ${row.condition}`} onClick={() => onDelete(row.index)}><Icon icon={Delete02Icon} className="size-4"/></Button>
      </div></TableCell>}
    </TableRow>)}{!rows.length && <TableRow><TableCell colSpan={editable ? 7 : 6} className="py-12 text-center text-muted-foreground">{t('usageEmptySearch')}</TableCell></TableRow>}</TableBody>
  </Table></div>
}

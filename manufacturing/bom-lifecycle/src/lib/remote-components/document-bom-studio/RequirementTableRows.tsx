import * as React from 'react'
import { ArrowDown01Icon, FileTextIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { ChangeReviewProps } from './ChangeTreeTable'
import { requirementReference, type RequirementRow } from './change-review-rows'
import { PlanReviewForm } from './PlanReviewForm'
import { showPlanValue, showReferenceUnit, requirementReviewStatus } from './plan-review-presentation'
import { StudioStatusBadge } from './StudioStatusBadge'

export function RequirementTableRows({ rows, editing, onEdit, pending = false, level = 2, ...props }: ChangeReviewProps & {
  rows: RequirementRow[]; editing?: string; onEdit: (key?: string) => void; pending?: boolean; level?: number
}) {
  const { i18n, runtime, onSave } = props
  const id = React.useId()
  return <>{rows.map(row => {
    const open = editing === row.key
    const label = row.feature?.name ?? row.key
    const { value: before, unit } = requirementReference(row)
    const reviewable = row.comparisonState !== 'unchanged' || Boolean(row.review)
    const status = requirementReviewStatus(row, pending)
    return <React.Fragment key={row.key}>
      <tr className={cn('border-t hover:bg-muted/40', open && 'bg-accent/50')} role="row" aria-level={level} data-requirement-key={row.key}>
        <td className="px-3 py-3"><div className="flex items-start gap-2" style={{ paddingLeft: (level - 1) * 18 }}><Icon icon={FileTextIcon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><p className="break-words font-medium">{label}</p>{row.comparison && row.comparison.ownerKind !== 'root' && <p className="text-xs text-muted-foreground">{row.comparison.objectName}</p>}</div></div></td>
        <td className="px-3 py-3 text-xs text-muted-foreground">{i18n.t('inlineRequirement')}</td>
        <td className="px-3 py-3 text-muted-foreground">—</td>
        <td className="px-3 py-3"><p className="break-words text-xs leading-5">{showPlanValue(before, i18n)} {showReferenceUnit(unit, row.observation?.unit, i18n)} → {showPlanValue(row.observation?.value, i18n)} {row.observation?.unit}</p></td>
        <td className="px-3 py-3"><div className="flex flex-wrap items-center gap-1.5"><StudioStatusBadge status={status} className="font-normal">{i18n.t(status)}</StudioStatusBadge>
          {reviewable && row.observation?.value != null && onSave && runtime && <Button size="sm" variant="ghost" className="h-auto whitespace-normal px-2" disabled={props.disabled} aria-expanded={open} aria-controls={`${id}-${row.key}`} onClick={() => onEdit(open ? undefined : row.key)}>{i18n.t(open ? 'collapse' : pending ? 'inlineChoose' : 'planReviewEdit')}<Icon icon={ArrowDown01Icon} className={cn('ml-1 size-3 shrink-0', open && 'rotate-180')} /></Button>}
        </div></td>
      </tr>
      {open && reviewable && runtime && onSave && <tr className="border-t bg-muted/30" role="row"><td colSpan={5} className="p-0" id={`${id}-${row.key}`}><PlanReviewForm key={`${props.product.id}:${row.key}`} row={row} product={props.product} runtime={runtime} i18n={i18n} onSave={onSave} onClose={() => onEdit(undefined)} inline disabled={props.disabled} serverError={props.serverError} /></td></tr>}
    </React.Fragment>
  })}</>
}

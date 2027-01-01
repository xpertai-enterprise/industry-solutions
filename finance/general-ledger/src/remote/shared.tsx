import { remoteText } from './remote.locale'
import { portraits } from '../lib/portraits'
import { createContext, useContext, useEffect, useLayoutEffect, type MutableRefObject, type ReactNode } from 'react'
import {
  AlertDialog,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogContent,
  AlertDialogCancel,
  AlertDialogAction,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@xpert-ai/shadcn-ui'
import type { Page } from './view-types'
import type { Locale } from '../domain/types'
import { roles, type FinanceRole as Role } from '../lib/roles'
export const tr = (locale: Locale) => (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
const en = {
  director: ['Zhi Heng', 'Finance lead'],
  accountant: ['Lin Xi', 'GL accountant'],
  reviewer: ['Gu Yan', 'Controller'],
  analyst: ['Cheng Cheng', 'Analyst'],
  solo: ['All-in-one assistant', 'All-in-one finance assistant']
}
export const name = (role: Role, l: Locale) => (l === 'zh-CN' ? roles[role].name : en[role][0])
export const title = (role: Role, l: Locale) => (l === 'zh-CN' ? roles[role].title : en[role][1])
export const team: Role[] = ['director', 'accountant', 'reviewer', 'analyst']
const titles: Record<Page, [string, string]> = {
  overview: ['财务概览', 'Financial overview'],
  banking: ['银行对账', 'Bank reconciliation'],
  documents: ['凭证原件', 'Originals & templates'],
  subledger: ['业务子账', 'Subledgers'],
  settlement: ['往来核销', 'Settlements'],
  payroll: ['人员与工资条', 'Staff & payslips'],
  controls: ['核算与项目', 'Projects & policies'],
  migration: ['旧账迁移', 'Legacy import'],
  analysis: ['管理报表', 'Management reports'],
  handover: ['账簿交接', 'Book administration'],
  fx: ['外币核算', 'Foreign currency'],
  cashbook: ['现金/银行日记账', 'Cash & bank'],
  journal: ['凭证录入', 'Voucher entry'],
  review: ['审核记账', 'Review & post'],
  ledger: ['总账与明细账', 'Ledger'],
  balance: ['科目余额表', 'Trial balance'],
  reports: ['财务报表', 'Statements'],
  close: ['期末结账', 'Period close'],
  setup: ['账簿管理', 'Books'],
  opening: ['期初余额', 'Opening balances'],
  accounts: ['会计科目', 'Accounts'],
  team: ['财务团队', 'Finance team'],
  audit: ['操作记录', 'Activity log']
}
export const pageTitle = (page: Page, l: Locale) => tr(l)(...titles[page])
export function Face({ role, size = 36 }: { role: Role; size?: number }) {
  return <img width={size} height={size} className="fn-face" src={portraits[role]} alt="" draggable={false} />
}
// Local editors decide what counts as unsaved input. The shell guards navigation between pages, books and periods.
export const PendingChanges = createContext<MutableRefObject<boolean> | null>(null)
const useEditorEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
export function usePending(changed: boolean) {
  const flag = useContext(PendingChanges)
  useEditorEffect(() => {
    if (!flag) return
    flag.current = changed
    return () => {
      flag.current = false
    }
  }, [flag, changed])
}
export const PlatformView = createContext(false)
export function Partner({ locale, role, children }: { locale: Locale; role: Role; children: ReactNode }) {
  if (useContext(PlatformView))
    return (
      <div className="fi-basis">
        <strong>{tr(locale)(...remoteText.common.shared.guidance)}</strong>
        <div>{children}</div>
      </div>
    )
  return (
    <div className="fn-partner">
      <Face role={role} />
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-sm">
          {name(role, locale)}
          <span className="ml-2 font-normal text-muted-foreground text-xs">{title(role, locale)}</span>
        </div>
        <div className="leading-5 mt-0.5 text-[13px]">{children}</div>
      </div>
    </div>
  )
}
export function Choose({
  label,
  choices,
  value,
  change,
  icon,
  disabled,
  cls
}: {
  label: string
  choices: [string, string][]
  value: string
  change: (s: string) => void
  icon?: ReactNode
  disabled?: boolean
  cls?: string
}) {
  return (
    <Select value={value} disabled={disabled} onValueChange={change}>
      <SelectTrigger className={cls} aria-label={label}>
        {icon}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map(([id, n]) => (
          <SelectItem value={id} key={id}>
            {n}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function Confirm({
  locale,
  heading,
  children,
  approve,
  close,
  action
}: {
  locale: Locale
  heading: string
  children: ReactNode
  approve: string
  close: () => void
  action: () => void
}) {
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{heading}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr(locale)(...remoteText.app.cancel)}</AlertDialogCancel>
          <AlertDialogAction onClick={action}>{approve}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

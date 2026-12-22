import {
  BadgeDollarSignIcon,
  BriefcaseBusinessIcon,
  CheckmarkCircle03Icon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  DatabaseIcon,
  FactoryIcon,
  FilePenLineIcon,
  FileUpIcon,
  Files01Icon,
  GitBranchIcon,
  GitCompareArrowsIcon,
  GitPullRequestCreateIcon,
  Layers01Icon,
  LockKeyholeIcon,
  MessagesSquareIcon,
  PackagePlusIcon,
  SearchCheckIcon,
  WorkflowIcon,
  Wrench01Icon
} from '@hugeicons/core-free-icons'
import { type IconSvgElement } from '@xpert-ai/shadcn-ui'
import type { FlowStatus } from '../model'

const ICONS: Record<string, IconSvgElement> = {
  'badge-dollar-sign': BadgeDollarSignIcon,
  'briefcase-business': BriefcaseBusinessIcon,
  'circle-check-big': CheckmarkCircle03Icon,
  'clipboard-check': ClipboardCheckIcon,
  'clipboard-list': ClipboardListIcon,
  database: DatabaseIcon,
  factory: FactoryIcon,
  'file-signature': FilePenLineIcon,
  files: Files01Icon,
  'file-up': FileUpIcon,
  'git-branch': GitBranchIcon,
  'git-compare': GitCompareArrowsIcon,
  'git-pull-request-create': GitPullRequestCreateIcon,
  layers: Layers01Icon,
  'layers-3': Layers01Icon,
  'lock-keyhole': LockKeyholeIcon,
  'messages-square': MessagesSquareIcon,
  'package-plus': PackagePlusIcon,
  'search-check': SearchCheckIcon,
  wrench: Wrench01Icon
}

export function iconFor(key: string): IconSvgElement {
  return ICONS[key] ?? WorkflowIcon
}

export function emojiFromUnified(unified: string): string {
  if (!unified) return ''
  const codePoints = unified.split('-').map((value) => Number.parseInt(value, 16))
  if (codePoints.some((value) => !Number.isFinite(value))) return ''
  return String.fromCodePoint(...codePoints)
}

export const STATUS_TONE: Record<FlowStatus, string> = {
  completed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  ready: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  active: 'border-primary/40 bg-primary/10 text-primary',
  blocked: 'border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300',
  not_started: 'border-border bg-muted/35 text-muted-foreground',
  not_applicable: 'border-border bg-muted/20 text-muted-foreground'
}

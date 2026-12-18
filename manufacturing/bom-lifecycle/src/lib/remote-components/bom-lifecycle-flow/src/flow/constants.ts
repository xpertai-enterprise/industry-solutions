import {
  BadgeDollarSign, BriefcaseBusiness, CircleCheckBig, ClipboardCheck, ClipboardList, Database, Factory,
  FileSignature, Files, FileUp, GitBranch, GitCompareArrows, GitPullRequestCreate, Layers3, LockKeyhole,
  MessagesSquare, PackagePlus, SearchCheck, Workflow, Wrench, type LucideIcon
} from 'lucide-react'
import type { FlowStatus } from '../model'

const ICONS: Record<string, LucideIcon> = {
  'badge-dollar-sign': BadgeDollarSign,
  'briefcase-business': BriefcaseBusiness,
  'circle-check-big': CircleCheckBig,
  'clipboard-check': ClipboardCheck,
  'clipboard-list': ClipboardList,
  database: Database,
  factory: Factory,
  'file-signature': FileSignature,
  files: Files,
  'file-up': FileUp,
  'git-branch': GitBranch,
  'git-compare': GitCompareArrows,
  'git-pull-request-create': GitPullRequestCreate,
  layers: Layers3,
  'layers-3': Layers3,
  'lock-keyhole': LockKeyhole,
  'messages-square': MessagesSquare,
  'package-plus': PackagePlus,
  'search-check': SearchCheck,
  wrench: Wrench
}

export function iconFor(key: string): LucideIcon {
  return ICONS[key] ?? Workflow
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

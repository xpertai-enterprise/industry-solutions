import type { I18n } from '../i18n'
import type { JsonObject } from '../bridge'
import type { FlowProjection } from '../model'

export interface StepWorkspaceProps {
  caseId: string
  nodeKey: string
  overview: JsonObject
  flow: FlowProjection
  i18n: I18n
  developmentMode: boolean
  readOnly?: boolean
  onBack: () => void
  onNavigate: (nodeId: string) => void
  onNavigateNode: (nodeKey: string) => void
  onRefreshOverview: () => Promise<void>
}

export interface RemoteTableState {
  items: JsonObject[]
  total: number
  page: number
  pageSize: number
  loading: boolean
  error: boolean
}

export type StepStatusTone = 'success' | 'warning' | 'danger' | 'neutral'

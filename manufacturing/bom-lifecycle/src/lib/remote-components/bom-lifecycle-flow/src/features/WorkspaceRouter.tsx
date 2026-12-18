import * as React from 'react'
import type { StepWorkspaceProps } from '../shared/contracts'
import { InquiryPackageWorkspace } from './inquiry-package/InquiryPackageWorkspace'
import { RequirementBaselineWorkspace } from './requirement-baseline/RequirementBaselineWorkspace'
import { TechnicalBomWorkspace } from './technical-bom/TechnicalBomWorkspace'
import { MaterialRequestWorkspace } from './material-request/MaterialRequestWorkspace'
import { PbomSelectionWorkspace } from './pbom-selection/PbomSelectionWorkspace'
import { ConfigurationDifferenceWorkspace } from './configuration-difference/ConfigurationDifferenceWorkspace'
import { SalesInquiryWorkspace } from './sales-inquiry/SalesInquiryWorkspace'

export const IMPLEMENTED_WORKSPACE_IDS = ['sales-inquiry', 'source-package', 'requirement-baseline', 'pbom-selection', 'feature-projection', 'technical-bom', 'material-request'] as const
export type ImplementedWorkspaceId = typeof IMPLEMENTED_WORKSPACE_IDS[number]

export function isImplementedWorkspace(value: string): value is ImplementedWorkspaceId {
  return IMPLEMENTED_WORKSPACE_IDS.some((id) => id === value)
}

export function WorkspaceRouter({ nodeId, ...props }: StepWorkspaceProps & { nodeId: ImplementedWorkspaceId }) {
  if (nodeId === 'sales-inquiry') return <SalesInquiryWorkspace {...props} />
  if (nodeId === 'source-package') return <InquiryPackageWorkspace {...props} />
  if (nodeId === 'requirement-baseline') return <RequirementBaselineWorkspace {...props} />
  if (nodeId === 'pbom-selection') return <PbomSelectionWorkspace {...props} />
  if (nodeId === 'feature-projection') return <ConfigurationDifferenceWorkspace {...props} />
  if (nodeId === 'technical-bom') return <TechnicalBomWorkspace {...props} />
  return <MaterialRequestWorkspace {...props} />
}

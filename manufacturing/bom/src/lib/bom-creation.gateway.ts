import { Injectable } from '@nestjs/common'
import { BomChangeDetail, BomWorkOrder } from './entities'

export interface BomCreationResult {
  bomId: string
  status: 'created'
  submittedAt: string
}

@Injectable()
export class BomCreationGateway {
  async createBomFromApprovedChanges(
    workOrder: BomWorkOrder,
    changes: BomChangeDetail[]
  ): Promise<BomCreationResult> {
    const idSource = workOrder.id ?? workOrder.workOrderNo ?? 'work-order'
    return {
      bomId: `placeholder-bom-${idSource.slice(0, 8)}`,
      status: 'created',
      submittedAt: new Date().toISOString()
    }
  }
}

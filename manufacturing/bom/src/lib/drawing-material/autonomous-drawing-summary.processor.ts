import { Injectable } from '@nestjs/common'
import { type ManagedQueueJob, PluginJobProcessor, RequestContext } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../constants'
import {
  AUTONOMOUS_DRAWING_SUMMARY_JOB_NAME,
  AUTONOMOUS_DRAWING_SUMMARY_QUEUE_NAME,
  AutonomousDrawingRequestService
} from './autonomous-drawing-request.service'

type AutonomousDrawingSummaryPayload = { requestId: string }

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: AUTONOMOUS_DRAWING_SUMMARY_QUEUE_NAME,
  jobName: AUTONOMOUS_DRAWING_SUMMARY_JOB_NAME,
  concurrency: 4
})
export class AutonomousDrawingSummaryProcessor {
  constructor(private readonly requestService: AutonomousDrawingRequestService) {}

  async handle(job: ManagedQueueJob<AutonomousDrawingSummaryPayload>) {
    await this.requestService.dispatchSummary({
      tenantId: RequestContext.currentTenantId() ?? undefined,
      organizationId: RequestContext.getOrganizationId() ?? undefined,
      userId: RequestContext.currentUserId() ?? undefined
    }, job.data.requestId)
  }
}

import { Injectable } from '@nestjs/common'
import { type ManagedQueueJob, PluginJobProcessor, RequestContext } from '@xpert-ai/plugin-sdk'
import {
  QUICK_QUOTATION_SOURCE_DISPATCH_JOB_NAME,
  QUICK_QUOTATION_SOURCE_MONITOR_JOB_NAME,
  QUICK_QUOTATION_SOURCE_QUEUE_NAME,
  QuickQuotationSourceExtractionQueueService,
  type QuickQuotationSourceExtractionQueuePayload
} from './quick-quotation-source-extraction-queue.service'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../constants'

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: QUICK_QUOTATION_SOURCE_QUEUE_NAME,
  jobName: QUICK_QUOTATION_SOURCE_DISPATCH_JOB_NAME,
  concurrency: 2
})
export class QuickQuotationSourceExtractionDispatchProcessor {
  constructor(
    private readonly queueService: QuickQuotationSourceExtractionQueueService
  ) {}

  async handle(job: ManagedQueueJob<QuickQuotationSourceExtractionQueuePayload>) {
    try {
      await this.queueService.dispatch(job.data)
    } catch (error) {
      if (isFinalAttempt(job)) {
        await this.queueService.reportFailure(
          scopeFromRequest(),
          job.data.sourceId,
          'assistant_dispatch_failed',
          'The image extraction assistant task could not be dispatched after three attempts.',
          job.data.executionId
        )
      }
      throw error
    }
  }
}

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: QUICK_QUOTATION_SOURCE_QUEUE_NAME,
  jobName: QUICK_QUOTATION_SOURCE_MONITOR_JOB_NAME,
  concurrency: 8
})
export class QuickQuotationSourceExtractionMonitorProcessor {
  constructor(
    private readonly queueService: QuickQuotationSourceExtractionQueueService
  ) {}

  async handle(job: ManagedQueueJob<QuickQuotationSourceExtractionQueuePayload>) {
    try {
      await this.queueService.monitor(job.data)
    } catch (error) {
      await this.queueService.reportFailure(
        scopeFromRequest(),
        job.data.sourceId,
        'assistant_monitor_failed',
        `The image extraction task status could not be monitored: ${errorMessage(error)}`.slice(0, 2_000),
        job.data.executionId
      )
      throw error
    }
  }
}

function isFinalAttempt(job: ManagedQueueJob) {
  const attempts = typeof job.opts?.['attempts'] === 'number' ? job.opts['attempts'] : 1
  return job.attemptsMade + 1 >= attempts
}

function scopeFromRequest() {
  return {
    tenantId: RequestContext.currentTenantId() ?? undefined,
    organizationId: RequestContext.getOrganizationId() ?? undefined,
    userId: RequestContext.currentUserId() ?? undefined
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

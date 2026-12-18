import { Injectable } from '@nestjs/common'
import { type ManagedQueueJob, PluginJobProcessor } from '@xpert-ai/plugin-sdk'
import {
  DRAWING_DISPATCH_JOB_NAME,
  DRAWING_MONITOR_JOB_NAME,
  DRAWING_QUEUE_NAME,
  DRAWING_QUEUE_PLUGIN_NAME,
  DrawingExtractionQueueService,
  type DrawingExtractionQueuePayload
} from './drawing-extraction-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: DRAWING_QUEUE_PLUGIN_NAME,
  queueName: DRAWING_QUEUE_NAME,
  jobName: DRAWING_DISPATCH_JOB_NAME,
  concurrency: 2
})
export class DrawingExtractionDispatchProcessor {
  constructor(private readonly queueService: DrawingExtractionQueueService) {}

  async handle(job: ManagedQueueJob<DrawingExtractionQueuePayload>) {
    try {
      await this.queueService.dispatch(job.data)
    } catch (error) {
      if (isFinalAttempt(job)) {
        await this.queueService.reportDispatchFailure(job.data, error)
      }
      throw error
    }
  }
}

@Injectable()
@PluginJobProcessor({
  pluginName: DRAWING_QUEUE_PLUGIN_NAME,
  queueName: DRAWING_QUEUE_NAME,
  jobName: DRAWING_MONITOR_JOB_NAME,
  concurrency: 8
})
export class DrawingExtractionMonitorProcessor {
  constructor(private readonly queueService: DrawingExtractionQueueService) {}

  async handle(job: ManagedQueueJob<DrawingExtractionQueuePayload>) {
    try {
      await this.queueService.monitor(job.data)
    } catch (error) {
      if (isFinalAttempt(job)) await this.queueService.reportMonitorFailure(job.data, error)
      throw error
    }
  }
}

function isFinalAttempt(job: ManagedQueueJob) {
  const attempts = typeof job.opts?.['attempts'] === 'number' ? job.opts['attempts'] : 1
  return job.attemptsMade + 1 >= attempts
}

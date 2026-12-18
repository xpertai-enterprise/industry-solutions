import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import {
  DRAWING_LIBRARY_INDEX_JOB_NAME,
  DRAWING_LIBRARY_MATCH_JOB_NAME,
  DRAWING_LIBRARY_QUEUE_NAME,
  DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
  DrawingLibraryQueueService,
  type DrawingLibraryIndexQueuePayload,
  type DrawingLibraryMatchQueuePayload
} from './drawing-library-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
  queueName: DRAWING_LIBRARY_QUEUE_NAME,
  jobName: DRAWING_LIBRARY_INDEX_JOB_NAME,
  concurrency: 4
})
export class DrawingLibraryIndexProcessor {
  constructor(private readonly queueService: DrawingLibraryQueueService) {}

  async handle(job: ManagedQueueJob<DrawingLibraryIndexQueuePayload>) {
    try {
      await this.queueService.processIndex(job.data)
    } catch (error) {
      if (isFinalAttempt(job)) await this.queueService.recordIndexFailure(job.data, safeError(error))
      throw error
    }
  }
}

@Injectable()
@PluginJobProcessor({
  pluginName: DRAWING_LIBRARY_QUEUE_PLUGIN_NAME,
  queueName: DRAWING_LIBRARY_QUEUE_NAME,
  jobName: DRAWING_LIBRARY_MATCH_JOB_NAME,
  concurrency: 4
})
export class DrawingLibraryMatchProcessor {
  constructor(private readonly queueService: DrawingLibraryQueueService) {}

  async handle(job: ManagedQueueJob<DrawingLibraryMatchQueuePayload>) {
    try {
      await this.queueService.processMatch(job.data)
    } catch (error) {
      if (isFinalAttempt(job)) await this.queueService.recordMatchFailure(job.data, safeError(error))
      throw error
    }
  }
}

function isFinalAttempt(job: ManagedQueueJob) {
  const attempts = typeof job.opts?.['attempts'] === 'number' ? job.opts['attempts'] : 1
  return job.attemptsMade + 1 >= attempts
}

function safeError(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 1000) : 'Drawing library background job failed.'
}

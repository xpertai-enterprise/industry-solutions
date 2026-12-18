import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { FEATURE_DISPATCH_JOB } from './feature-dispatch-outbox'
import { FeatureDispatchService } from './feature-dispatch.service'

@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'evolution', jobName: FEATURE_DISPATCH_JOB, concurrency: 2 })
export class FeatureDispatchProcessor {
  constructor(private readonly dispatch: FeatureDispatchService) {}
  async handle(job: ManagedQueueJob<unknown>) {
    const input = z.object({ eventId: z.string().min(1) }).strict().parse(job.data)
    await this.dispatch.dispatch(input.eventId)
  }
}

import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  MATERIAL_MATCH_JOB_NAME,
  MATERIAL_MATCH_QUEUE_NAME,
  MaterialMatchQueueService,
  type MaterialMatchQueuePayload
} from './material-match-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: MATERIAL_MATCH_QUEUE_NAME,
  jobName: MATERIAL_MATCH_JOB_NAME,
  concurrency: 4
})
export class MaterialMatchProcessor {
  constructor(private readonly queueService: MaterialMatchQueueService) {}

  async handle(job: ManagedQueueJob<MaterialMatchQueuePayload>) {
    await this.queueService.process(job.data)
  }
}


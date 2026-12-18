import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  MATERIAL_INDEX_JOB_NAME,
  MATERIAL_INDEX_QUEUE_NAME,
  MaterialIndexQueueService,
  type MaterialIndexQueuePayload
} from './material-index-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: MATERIAL_INDEX_QUEUE_NAME,
  jobName: MATERIAL_INDEX_JOB_NAME,
  concurrency: 4
})
export class MaterialIndexProcessor {
  constructor(private readonly queueService: MaterialIndexQueueService) {}

  async handle(job: ManagedQueueJob<MaterialIndexQueuePayload>) {
    await this.queueService.process(job.data)
  }
}

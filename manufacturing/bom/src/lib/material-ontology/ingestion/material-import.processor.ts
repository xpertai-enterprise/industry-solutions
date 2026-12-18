import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  MATERIAL_IMPORT_JOB_NAME,
  MATERIAL_IMPORT_QUEUE_NAME,
  MaterialImportQueueService,
  type MaterialImportQueuePayload
} from './material-import-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: MATERIAL_IMPORT_QUEUE_NAME,
  jobName: MATERIAL_IMPORT_JOB_NAME,
  concurrency: 2
})
export class MaterialImportProcessor {
  constructor(private readonly queueService: MaterialImportQueueService) {}

  async handle(job: ManagedQueueJob<MaterialImportQueuePayload>) {
    await this.queueService.process(job.data)
  }
}

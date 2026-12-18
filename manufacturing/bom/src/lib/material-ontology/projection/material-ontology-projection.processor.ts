import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob } from '@xpert-ai/plugin-sdk'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import {
  MATERIAL_ONTOLOGY_PROJECTION_JOB_NAME,
  MATERIAL_ONTOLOGY_PROJECTION_QUEUE_NAME,
  MaterialOntologyProjectionQueueService,
  type MaterialOntologyProjectionQueuePayload
} from './material-ontology-projection-queue.service'

@Injectable()
@PluginJobProcessor({
  pluginName: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  queueName: MATERIAL_ONTOLOGY_PROJECTION_QUEUE_NAME,
  jobName: MATERIAL_ONTOLOGY_PROJECTION_JOB_NAME,
  concurrency: 1
})
export class MaterialOntologyProjectionProcessor {
  constructor(private readonly queueService: MaterialOntologyProjectionQueueService) {}

  async handle(job: ManagedQueueJob<MaterialOntologyProjectionQueuePayload>) {
    await this.queueService.process(job.data)
  }
}

import { Injectable } from '@nestjs/common'
import { PluginJobProcessor, type ManagedQueueJob, type ManagedQueueJobContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_NAME } from '../../constants'
import { DocumentExecutionService } from './document-execution.service'
import { ProductIntakeTaskService, PRODUCT_INTAKE_RECONCILE, type IntakeWatch } from './product-intake-task.service'

@Injectable()
@PluginJobProcessor({ pluginName: BOM_LIFECYCLE_PLUGIN_NAME, queueName: 'product-intake', jobName: PRODUCT_INTAKE_RECONCILE, concurrency: 1 })
export class ProductIntakeProcessor {
  constructor(private readonly tasks: ProductIntakeTaskService, private readonly executions: DocumentExecutionService) {}
  async handle(job: ManagedQueueJob<IntakeWatch>, context: ManagedQueueJobContext) {
    if (!context.tenantId || !context.organizationId || !context.userId) throw new Error('Product intake requires restored tenant, organization and user')
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId }
    const executionOperationId = await this.tasks.recoveryFence(scope, job.data)
    if (!executionOperationId) return
    try {
      const decision = await this.tasks.reconcile(scope, job.data)
      if (!decision) return
      if (decision.input && decision.actor) {
        if (decision.pipeline) await this.tasks.submitPipelineContinuation(decision.actor, decision.input)
        else await this.executions.start(decision.actor, decision.input, decision.options)
      }
      await this.tasks.schedule(scope, { ...job.data, pass: job.data.pass + 1 })
    } catch (error) {
      const configuredAttempts = job.opts?.['attempts']
      const attempts = typeof configuredAttempts === 'number' && configuredAttempts > 0 ? configuredAttempts : 1
      if ((job.attemptsMade ?? 0) + 1 >= attempts)
        await this.tasks.pauseAfterFailure(scope, job.data, executionOperationId)
      throw error
    }
  }
}

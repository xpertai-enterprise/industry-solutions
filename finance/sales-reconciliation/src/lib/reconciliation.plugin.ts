import { ReconciliationProject } from './reconciliation-project.entity'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { ReconciliationProjectTypeProvider } from './reconciliation-project-type.provider'
import { TypeOrmModule } from '@nestjs/typeorm'
import {
  type IOnPluginBootstrap,
  type IOnPluginDestroy,
  XpertServerPlugin
} from '@xpert-ai/plugin-sdk'
import { SALES_RECONCILIATION_ENTITIES } from './entities'
import { SalesReconciliationMiddleware } from './reconciliation.middleware'
import { SalesReconciliationRunProcessor } from './reconciliation-queue.processor'
import { SalesReconciliationQueueService } from './reconciliation-queue.service'
import { SalesReconciliationViewProvider } from './reconciliation-view.provider'
import { SalesReconciliationService } from './reconciliation.service'

@XpertServerPlugin({
  imports: [TypeOrmModule.forFeature([...SALES_RECONCILIATION_ENTITIES, ReconciliationProject])],
  entities: [...SALES_RECONCILIATION_ENTITIES, ReconciliationProject],
  providers: [
    ReconciliationProjectService,
    ReconciliationProjectTypeProvider,
    SalesReconciliationService,
    SalesReconciliationQueueService,
    SalesReconciliationRunProcessor,
    SalesReconciliationMiddleware,
    SalesReconciliationViewProvider
  ],
  exports: [
    ReconciliationProjectService,
    ReconciliationProjectTypeProvider,
    SalesReconciliationService,
    SalesReconciliationQueueService,
    SalesReconciliationMiddleware
  ]
})
export class SalesReconciliationPlugin implements IOnPluginBootstrap, IOnPluginDestroy {
  onPluginBootstrap() {
    if (process.env['XPERT_PLUGIN_DEBUG'] === '1') {
      console.debug('[sales-reconciliation] plugin bootstrapped')
    }
  }

  onPluginDestroy() {
    if (process.env['XPERT_PLUGIN_DEBUG'] === '1') {
      console.debug('[sales-reconciliation] plugin destroyed')
    }
  }
}

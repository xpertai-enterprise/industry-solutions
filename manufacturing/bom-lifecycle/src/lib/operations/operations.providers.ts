import { CaseOperationsMiddleware } from './agent/case-operations.middleware'
import { OperationsAnalyticsMiddleware } from './agent/operations-analytics.middleware'
import { CaseOperationsService } from './application/case-operations.service'
import { OperationsProjectionService } from './application/operations-projection.service'
import { OperationsAnalyticsQueryService } from './application/operations-analytics-query.service'
import { OperationsSlaCalculatorService } from './domain/sla-calculator.service'
import { OperationsWorkCalendarService } from './domain/work-calendar'
import { CaseOperationsViewProvider } from './view/case-operations-view.provider'
import { OperationsDashboardViewProvider } from './view/operations-dashboard-view.provider'

/** Composed in the plugin root so mutation services share the canonical flow executor. */
export const OPERATIONS_PROVIDERS = [
  OperationsWorkCalendarService,
  OperationsSlaCalculatorService,
  OperationsProjectionService,
  OperationsAnalyticsQueryService,
  CaseOperationsService,
  CaseOperationsMiddleware,
  OperationsAnalyticsMiddleware,
  CaseOperationsViewProvider,
  OperationsDashboardViewProvider
] as const


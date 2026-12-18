import type { ExecutionReference } from './execution-reference'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn
} from 'typeorm'
import { reconciliationTableName } from './constants'
import type {
  BatchStatus,
  BatchTotals,
  ExceptionSeverity,
  ExceptionStatus,
  InvoiceSource,
  InvoiceStatus,
  ReviewDecision,
  RuleStatus,
  RunStatus,
  SourceReadiness,
  SourceRole,
  SourceStatus,
  StoredFileReference
} from './types'

export abstract class ScopedRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string | null

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string | null

  @Column({ type: 'varchar', nullable: true })
  createdById?: string | null

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date
}

@Entity(reconciliationTableName('batch'))
@Index(['tenantId', 'organizationId', 'batchCode'], { unique: true })
@Index(['tenantId', 'organizationId', 'status'])
export class ReconciliationBatch extends ScopedRecord {
  @Index()
  @Column({ type: 'uuid', nullable: true })
  businessProjectId?: string | null

  @Column({ type: 'varchar' })
  batchCode!: string

  @Column({ type: 'varchar' })
  companyCode!: string

  @Column({ type: 'varchar' })
  companyName!: string

  @Column({ type: 'integer' })
  fiscalYear!: number

  @Column({ type: 'integer' })
  period!: number

  @Column({ type: 'integer', default: 1 })
  revisionNo!: number

  @Column({ type: 'varchar', default: 'draft' })
  status!: BatchStatus

  @Column({ type: 'jsonb', nullable: true })
  sourceReadiness?: SourceReadiness | null

  @Column({ type: 'jsonb', nullable: true })
  totals?: BatchTotals | null

  @Column({ type: 'uuid', nullable: true })
  parentBatchId?: string | null

  @Column({ type: 'timestamptz', nullable: true })
  sealedAt?: Date | null

  @Column({ type: 'varchar', nullable: true })
  sealedById?: string | null

  @VersionColumn()
  rowVersion!: number
}

@Entity(reconciliationTableName('source_file'))
@Index(['tenantId', 'organizationId', 'batchId', 'role'])
export class ReconciliationSourceFile extends ScopedRecord {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'varchar' })
  role!: SourceRole

  @Column({ type: 'varchar' })
  originalName!: string

  @Column({ type: 'varchar' })
  mimeType!: string

  @Column({ type: 'integer' })
  size!: number

  @Column({ type: 'varchar' })
  fileHash!: string

  @Column({ type: 'jsonb', nullable: true })
  fileReference?: StoredFileReference | null

  @Column({ type: 'uuid', nullable: true })
  fileAssetId?: string | null

  @Column({ type: 'integer', default: 0 })
  rowCount!: number

  @Column({ type: 'varchar', default: 'uploaded' })
  status!: SourceStatus

  @Column({ type: 'text', nullable: true })
  errorMessage?: string | null
}

@Entity(reconciliationTableName('invoice_record'))
@Index(['tenantId', 'organizationId', 'batchId', 'sourceType'])
@Index(['tenantId', 'organizationId', 'batchId', 'invoiceNo'])
@Index(['tenantId', 'organizationId', 'batchId', 'customerCode'])
@Index(['tenantId', 'organizationId', 'batchId', 'status'])
export class ReconciliationInvoiceRecord extends ScopedRecord {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'varchar' })
  sourceType!: InvoiceSource

  @Column({ type: 'varchar' })
  businessKey!: string

  @Column({ type: 'varchar' })
  invoiceNo!: string

  @Column({ type: 'varchar', nullable: true })
  referenceInvoiceNo?: string | null

  @Column({ type: 'varchar', nullable: true })
  customerCode?: string | null

  @Column({ type: 'varchar', nullable: true })
  customerName?: string | null

  @Column({ type: 'varchar', nullable: true })
  customerTaxNo?: string | null

  @Column({ type: 'date', nullable: true })
  invoiceDate?: string | null

  @Column({ type: 'varchar', default: 'CNY' })
  currency!: string

  @Column({ type: 'varchar', nullable: true })
  materialCode?: string | null

  @Column({ type: 'varchar', nullable: true })
  materialName?: string | null

  @Column({ type: 'double precision', nullable: true })
  quantity?: number | null

  @Column({ type: 'double precision', default: 0 })
  grossAmount!: number

  @Column({ type: 'double precision', default: 0 })
  taxAmount!: number

  @Column({ type: 'double precision', default: 0 })
  netAmount!: number

  @Column({ type: 'varchar', nullable: true })
  materialGroup?: string | null

  @Column({ type: 'varchar', nullable: true })
  invoiceUser?: string | null

  @Column({ type: 'varchar', nullable: true })
  incomeType?: string | null

  @Column({ type: 'varchar', default: 'pending' })
  status!: InvoiceStatus

  @Column({ type: 'uuid', nullable: true })
  matchedRecordId?: string | null

  @Column({ type: 'double precision', default: 0 })
  grossDifference!: number

  @Column({ type: 'double precision', default: 0 })
  taxDifference!: number

  @Column({ type: 'double precision', default: 0 })
  netDifference!: number

  @VersionColumn()
  rowVersion!: number
}

@Entity(reconciliationTableName('master_data'))
@Index(['tenantId', 'organizationId', 'batchId', 'dataType', 'entryKey'], { unique: true })
export class ReconciliationMasterData extends ScopedRecord {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'varchar' })
  dataType!: 'customer' | 'material'

  @Column({ type: 'varchar' })
  entryKey!: string

  @Column({ type: 'jsonb' })
  data!: Record<string, string | number | boolean | null>
}

@Entity(reconciliationTableName('rule'))
@Index(['tenantId', 'organizationId', 'ruleCode', 'version'], { unique: true })
@Index(['tenantId', 'organizationId', 'status', 'priority'])
export class ReconciliationRule extends ScopedRecord {
  @Column({ type: 'varchar' })
  ruleCode!: string

  @Column({ type: 'varchar' })
  name!: string

  @Column({ type: 'varchar' })
  ruleType!: 'matching' | 'enrichment' | 'exception'

  @Column({ type: 'varchar', default: 'draft' })
  status!: RuleStatus

  @Column({ type: 'integer', default: 1 })
  version!: number

  @Column({ type: 'integer', default: 100 })
  priority!: number

  @Column({ type: 'date', nullable: true })
  effectiveFrom?: string | null

  @Column({ type: 'date', nullable: true })
  effectiveTo?: string | null

  @Column({ type: 'jsonb' })
  conditionJson!: Record<string, unknown>

  @Column({ type: 'jsonb' })
  actionJson!: Record<string, unknown>

  @Column({ type: 'text', nullable: true })
  description?: string | null
}

@Entity(reconciliationTableName('exception_case'))
@Index(['tenantId', 'organizationId', 'batchId', 'status'])
@Index(['tenantId', 'organizationId', 'batchId', 'severity'])
export class ReconciliationExceptionCase extends ScopedRecord {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'uuid', nullable: true })
  invoiceRecordId?: string | null

  @Column({ type: 'varchar' })
  type!: string

  @Column({ type: 'varchar' })
  severity!: ExceptionSeverity

  @Column({ type: 'varchar', default: 'open' })
  status!: ExceptionStatus

  @Column({ type: 'varchar' })
  title!: string

  @Column({ type: 'text' })
  reason!: string

  @Column({ type: 'jsonb' })
  evidence!: Record<string, unknown>

  @Column({ type: 'text' })
  aiSuggestion!: string

  @Column({ type: 'varchar', nullable: true })
  decision?: ReviewDecision | null

  @Column({ type: 'varchar', nullable: true })
  ownerId?: string | null

  @Column({ type: 'text', nullable: true })
  reviewNote?: string | null

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date | null
}

@Entity(reconciliationTableName('review_action'))
@Index(['tenantId', 'organizationId', 'exceptionId'])
export class ReconciliationReviewAction extends ScopedRecord {
  @Column({ type: 'uuid' })
  exceptionId!: string

  @Column({ type: 'varchar' })
  action!: ReviewDecision

  @Column({ type: 'varchar' })
  fromStatus!: ExceptionStatus

  @Column({ type: 'varchar' })
  toStatus!: ExceptionStatus

  @Column({ type: 'text' })
  changeSummary!: string
}

@Entity(reconciliationTableName('run'))
@Index(['tenantId', 'organizationId', 'batchId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'status'])
export class ReconciliationRun extends ScopedRecord {
  @Column({ type: 'jsonb', nullable: true })
  execution?: ExecutionReference | null

  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'varchar', default: 'queued' })
  status!: RunStatus

  @Column({ type: 'varchar', default: 'queued' })
  phase!: string

  @Column({ type: 'integer', default: 0 })
  progress!: number

  @Column({ type: 'varchar', nullable: true })
  jobId?: string | null

  @Column({ type: 'jsonb', nullable: true })
  metrics?: Record<string, number> | null

  @Column({ type: 'timestamptz', nullable: true })
  startedAt?: Date | null

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt?: Date | null

  @Column({ type: 'text', nullable: true })
  errorMessage?: string | null
}

@Entity(reconciliationTableName('export_artifact'))
@Index(['tenantId', 'organizationId', 'batchId', 'createdAt'])
export class ReconciliationExportArtifact extends ScopedRecord {
  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'uuid', nullable: true })
  runId?: string | null

  @Column({ type: 'varchar' })
  fileName!: string

  @Column({ type: 'varchar' })
  mimeType!: string

  @Column({ type: 'integer' })
  size!: number

  @Column({ type: 'jsonb' })
  fileReference!: StoredFileReference
}

@Entity(reconciliationTableName('audit_event'))
@Index(['tenantId', 'organizationId', 'batchId', 'createdAt'])
export class ReconciliationAuditEvent extends ScopedRecord {
  @Column({ type: 'jsonb', nullable: true })
  execution?: ExecutionReference | null

  @Column({ type: 'uuid' })
  batchId!: string

  @Column({ type: 'varchar' })
  entityType!: string

  @Column({ type: 'varchar' })
  entityId!: string

  @Column({ type: 'varchar' })
  action!: string

  @Column({ type: 'varchar' })
  summary!: string

  @Column({ type: 'jsonb', nullable: true })
  detail?: Record<string, unknown> | null
}

export const SALES_RECONCILIATION_ENTITIES = [
  ReconciliationBatch,
  ReconciliationSourceFile,
  ReconciliationInvoiceRecord,
  ReconciliationMasterData,
  ReconciliationRule,
  ReconciliationExceptionCase,
  ReconciliationReviewAction,
  ReconciliationRun,
  ReconciliationExportArtifact,
  ReconciliationAuditEvent
] as const

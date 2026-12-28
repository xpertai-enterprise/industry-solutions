import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import type { ErpPipelineExecutionReceipt } from '@xpert-ai/erp-core'

@Entity('plugin_procurement_erp_pipeline_receipt')
@Index(
  'uq_procurement_erp_pipeline_receipt_idempotency',
  ['tenantId', 'organizationId', 'projectId', 'idempotencyKey'],
  { unique: true }
)
@Index(['tenantId', 'organizationId', 'projectId', 'caseId', 'createdAt'])
export class ProcurementErpPipelineReceipt {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Column({ type: 'varchar' })
  tenantId!: string

  @Column({ type: 'varchar', nullable: true })
  organizationId?: string | null

  @Column({ type: 'varchar', nullable: true })
  workspaceId?: string | null

  @Column({ type: 'varchar', nullable: true })
  projectId?: string | null

  @Column({ type: 'uuid' })
  caseId!: string

  @Column({ type: 'varchar', length: 512 })
  idempotencyKey!: string

  @Column({ type: 'varchar', length: 256 })
  operationRef!: string

  @Column({ type: 'varchar', length: 64 })
  status!: ErpPipelineExecutionReceipt['status']

  @Column({ type: 'varchar', length: 256 })
  digest!: string

  @Column({ type: 'json' })
  receipt!: ErpPipelineExecutionReceipt

  @CreateDateColumn()
  createdAt?: Date
}

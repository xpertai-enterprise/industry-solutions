import { Column, Entity, Index } from 'typeorm'
import { ScopedRecord } from './entities'
import { reconciliationTableName } from './constants'

@Entity(reconciliationTableName('project'))
@Index(['tenantId', 'organizationId', 'companyCode', 'fiscalYear', 'period'], { unique: true })
@Index(['tenantId', 'workspaceProjectId'], { unique: true })
export class ReconciliationProject extends ScopedRecord {
  @Column({ type: 'varchar' }) companyCode!: string
  @Column({ type: 'varchar' }) companyName!: string
  @Column({ type: 'integer' }) fiscalYear!: number
  @Column({ type: 'integer' }) period!: number
  @Column({ type: 'uuid' }) workspaceProjectId!: string
  @Column({ type: 'uuid' }) xpertId!: string
  @Column({ type: 'varchar', default: 'pending' }) workspaceSyncStatus!: 'pending' | 'ready' | 'failed'
  @Column({ type: 'text', nullable: true }) workspaceSyncError?: string | null
  @Column({ type: 'timestamptz', nullable: true }) archivedAt?: Date | null
}

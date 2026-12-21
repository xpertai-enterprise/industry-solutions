import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import type { FollowUpState } from '../../domain/follow-up.js'
import type { FollowUpCard } from '../../domain/follow-up-view.js'
import type { AssistantRun } from './assistant-model.js'
import { PROVIDER } from '../workbench.js'

/** Shared coordination only. Journal entries, approvals and statement effects always come from FinanceLedgerEntity. */
@Entity(pluginArtifactTableName(PROVIDER, 'close_follow_up'))
@Index(['tenantId', 'organizationId', 'bookId', 'periodId', 'voucherId'], { unique: true })
@Index(['tenantId', 'organizationId', 'projectId'])
@Index(['tenantId', 'organizationId', 'executionId'])
export class FollowUpEntity {
  @PrimaryGeneratedColumn('uuid') id!: string
  @Column('varchar') tenantId!: string
  @Column('varchar') organizationId!: string
  @Column('varchar') userId!: string
  @Column('varchar') entityId!: string
  @Column('varchar') bookId!: string
  @Column('varchar') periodId!: string
  @Column('varchar') projectId!: string
  @Column('varchar') instanceId!: string
  @Column('varchar') sourceRoundId!: string
  @Column('integer') round!: number
  @Column('varchar') voucherId!: string
  @Column('varchar') maker!: string
  @Column('integer') version!: number
  @Column('simple-json') state!: FollowUpState
  @Column('simple-json') history!: FollowUpCard['history']
  @Column('varchar') assistantRole!: FollowUpCard['role']
  @Column('varchar') assistantId!: string
  @Column('varchar') runKey!: string
  @Column({ type: 'varchar', nullable: true }) executionId!: string | null
  @Column({ type: 'simple-json', nullable: true }) run!: AssistantRun | null
  @Column('simple-json') pastRuns!: AssistantRun[]
}
export const scoped = (row: FollowUpEntity) => ({
  tenantId: row.tenantId,
  organizationId: row.organizationId,
  id: row.id,
  version: row.version
})

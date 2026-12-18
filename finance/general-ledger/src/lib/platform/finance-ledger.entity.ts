import { pluginArtifactTableName } from '@xpert-ai/plugin-sdk'
import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm'
import type { Receipt } from '../../application/repository.js'
import type { Book } from '../../domain/types.js'
import { PROVIDER } from '../workbench.js'

/** One owner's simulation, including its idempotency history, is replaced in one conditional ORM write. */
@Entity(pluginArtifactTableName(PROVIDER, 'practice_ledger'))
@Index(['tenantId', 'organizationId', 'userId', 'bookId'], { unique: true })
@Index(['tenantId', 'organizationId', 'userId', 'createRequestId'], { unique: true })
@Index(['tenantId', 'organizationId', 'userId', 'entityId', 'name'], { unique: true })
@Index(['tenantId', 'organizationId', 'userId', 'newCompany'], { unique: true })
export class FinanceLedgerEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 128 })
  tenantId!: string

  @Column({ type: 'varchar', length: 128 })
  organizationId!: string

  @Column({ type: 'varchar', length: 128 })
  userId!: string

  @Column({ type: 'varchar', length: 128 })
  bookId!: string

  @Column({ type: 'varchar', length: 128 })
  entityId!: string

  @Column({ type: 'varchar', length: 120 })
  name!: string

  /** Only the founding book reserves the company's name. Additional books reference its entity ID. */
  @Column({ type: 'varchar', length: 160, nullable: true })
  newCompany!: string | null

  @Column({ type: 'varchar', length: 160 })
  createRequestId!: string

  @Column({ type: 'text' })
  createFingerprint!: string

  @Column({ type: 'integer' })
  revision!: number

  /** Denormalized lookup only. Expiry and capabilities are verified on the loaded book. */
  @Column({ type: 'text', nullable: true })
  memberIndex!: string | null

  @Column({ type: 'simple-json' })
  book!: Book

  @Column({ type: 'simple-json' })
  receipts!: Receipt[]
}

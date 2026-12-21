import { pluginArtifactTableName, type PluginAgentEvent, type EventDecision } from '@xpert-ai/plugin-sdk'
import { Column, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm'
import type { FinanceEvent } from '../../domain/events.js'
import type { FinanceRole } from '../roles.js'
import { PROVIDER } from '../workbench.js'

const table = (name: string) => pluginArtifactTableName(PROVIDER, name)
export const journalPrefix = table('event')
abstract class Owned {
  @PrimaryColumn('varchar') id!: string
  @Column('varchar') tenantId!: string
  @Column('varchar') organizationId!: string
  @Column('varchar') userId!: string
  @Column('varchar') bookId!: string
}
@Entity(table('domain_event'))
@Index(['tenantId', 'organizationId', 'userId', 'bookId', 'command', 'ordinal'], { unique: true })
export class DomainFact extends Owned {
  @Column('varchar') command!: string
  @Column('integer') ordinal!: number
  @Column('varchar') occurredAt!: string
  @Column('simple-json') payload!: FinanceEvent
}

export interface Policy {
  role?: FinanceRole
  types: FinanceEvent['type'][]
  mode: 'inbox' | 'digest' | 'immediate' | 'group'
  conversationId?: string
  quietStart: number
  quietEnd: number
  windowMinutes: number
  dailyLimit: number
}
@Entity(table('event_subscription'))
@Index(['tenantId', 'organizationId', 'userId', 'bookId', 'enabled'])
export class Subscription extends Owned {
  @Column('varchar') assistant!: string
  @Column('varchar') project!: string
  @Column('varchar') workspace!: string
  @Column('varchar') binding!: string
  @Column('integer') generation!: number
  @Column('boolean') enabled!: boolean
  @Column('simple-json') policy!: Policy
}
@Entity(table('event_route'))
@Index(['tenant', 'org', 'ref'], { unique: true })
export class EventRoute {
  @PrimaryColumn('varchar') binding!: string
  @Column('varchar') tenant!: string
  @Column('varchar') org!: string
  @Column('varchar') ref!: string
  @Column('integer') revision!: number
  @Column('boolean') enabled!: boolean
}
@Entity(table('event_fact'))
@Index(['binding', 'source'], { unique: true })
@Index(['binding', 'receipt', 'seq'])
export class JournalFact {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' }) seq!: string
  @Index({ unique: true }) @Column('varchar') id!: string
  @Column('varchar') binding!: string
  @Column('varchar') source!: string
  @Column('jsonb') event!: PluginAgentEvent
  @Column('jsonb') snapshot!: FinanceEvent
  @Column('varchar', { nullable: true }) receipt!: string | null
  @Column('varchar', { nullable: true }) error!: string | null
  @Column('jsonb', { nullable: true }) decision!: EventDecision | null
  @Column('bigint', { nullable: true }) fence!: string | null
}
@Entity(table('event_intent'))
@Index(['subscription', 'generation', 'subject', 'state'])
export class Intent {
  @PrimaryColumn('varchar') id!: string
  @Column('varchar') subscription!: string
  @Column('integer') generation!: number
  @Column('varchar') subject!: string
  @Column('integer') revision!: number
  @Column('varchar') due!: string
  @Column('varchar') day!: string
  @Column('varchar') state!: 'waiting' | 'sending' | 'accepted' | 'superseded' | 'settled' | 'review' | 'cancelled'
  @Column('varchar') reason!: string
}

export interface Summary {
  title: string
  /** Short value for the authorized record header, independent of translated row labels. */
  headline?: string
  company?: string
  rows: [string, string][]
  kind: 'receivables' | 'cashbook' | 'voucher' | 'profit' | 'cash' | 'report' | 'other'
  account?: string
  voucher?: string
}
@Entity(table('query_evidence'))
@Index(['tenantId', 'organizationId', 'userId', 'bookId', 'observed'])
export class Evidence extends Owned {
  @Column('varchar') role!: FinanceRole
  @Column('varchar') operation!: string
  @Column('varchar') period!: string
  @Column('integer') revision!: number
  @Column('varchar') observed!: string
  @Column('varchar') execution!: string
  @Column('varchar') inputAnchor!: string
  @Column('varchar') receipt!: string
  @Column('varchar') conversation!: string
  @Column('varchar') project!: string
  @Column('varchar') fingerprint!: string
  @Column('simple-json') summary!: Summary
}
@Entity(table('insight'))
@Index(['tenantId', 'organizationId', 'userId', 'assistant', 'role', 'bookId', 'period'])
export class FinanceInsight extends Owned {
  @Column('varchar') assistant!: string
  @Column('varchar') role!: FinanceRole
  @Column('varchar') appointment!: string
  @Column('varchar') project!: string
  @Column('varchar') period!: string
  @Column('integer') revision!: number
  @Column('varchar') execution!: string
  @Column('varchar') subject!: string
  @Column('varchar') status!: 'open' | import('../insight-model.js').Resolution
  @Column('varchar') observed!: string
  @Column('varchar') updated!: string
  @Column('simple-json') evidence!: string[]
  @Column('simple-json') content!: Pick<
    import('../insight-model.js').InsightView,
    'title' | 'finding' | 'recommendation' | 'priority' | 'proposedTask'
  >
}
export const activityEntities = [FinanceInsight, DomainFact, Subscription, EventRoute, JournalFact, Intent, Evidence]

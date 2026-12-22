import { randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException, ForbiddenException, Inject } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Column, Entity, Index, PrimaryColumn, type Repository } from 'typeorm'
import { z } from 'zod'
import {
  ConversationRuntimeCapability,
  MessageWidgetProvider,
  WidgetActionProvider,
  RequestContext,
  pluginArtifactTableName,
  type IMessageWidgetProvider,
  type IWidgetActionProvider,
  type WidgetActionContext,
  type MessageWidgetReference,
  type IAgentMiddlewareContext
} from '@xpert-ai/plugin-sdk'
import { FinanceStore } from './finance-store.js'
import { scopeSchema } from './schemas.js'
import { PROVIDER } from '../workbench.js'
import type { FinanceRole } from '../roles.js'
import { bookLabel } from '../ledger-tools.js'
import { provider, renderLedger, visible, type Choice, type Option } from './ledger-widget.js'
import type { Book } from '../../domain/types.js'

@Entity(pluginArtifactTableName(PROVIDER, 'ledger_choice'))
@Index(['tenantId', 'organizationId', 'userId', 'executionId', 'appointmentId'], { unique: true })
export class LedgerChoice {
  @PrimaryColumn('varchar') id!: string
  @Column('varchar') tenantId!: string
  @Column('varchar') organizationId!: string
  @Column('varchar') userId!: string
  @Column('varchar') threadId!: string
  @Column('varchar') executionId!: string
  @Column('varchar') appointmentId!: string
  @Column('varchar') role!: FinanceRole
  @Column('integer') version!: number
  @Column('simple-json') value!: Choice
}
export type PickerContext = Pick<
  IAgentMiddlewareContext,
  'threadId' | 'executionId' | 'runtime' | 'userId' | 'organizationId' | 'tenantId'
>
export function actor() {
  return scopeSchema.parse({
    tenantId: RequestContext.currentTenantId(),
    organizationId: RequestContext.getOrganizationId(),
    userId: RequestContext.currentUserId()
  })
}
export function owner(ctx: PickerContext, appointmentId: string) {
  const identity = actor()
  if (
    !ctx.threadId ||
    !ctx.executionId ||
    !appointmentId ||
    identity.userId !== ctx.userId ||
    identity.organizationId !== ctx.organizationId ||
    identity.tenantId !== ctx.tenantId
  )
    throw new ForbiddenException()
  return { ...identity, threadId: ctx.threadId, executionId: ctx.executionId, appointmentId }
}
export function choices(books: Book[]): Option[] {
  return books.map((b) => ({
    ...bookLabel(b),
    revision: b.revision,
    months: b.periods
      .filter((p) => b.active && p.status !== 'future')
      .map((p) => ({ period: p.id, state: p.published ? '已签发' : p.status === 'closed' ? '已结账' : '进行中' }))
  }))
}
const names = ['pick', 'month', 'back', 'search', 'prev', 'next', 'reset', 'confirm', 'cancel'] as const
type Operation = (typeof names)[number]
const fields = z
  .object({
    version: z.string().regex(/^\d+$/),
    search: z.string().trim().max(64).nullable().optional(),
    book: z
      .string()
      .regex(/^[a-f0-9]{16}$/)
      .optional(),
    revision: z.string().regex(/^\d+$/).optional(),
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
  })
  .strict()
function stale(): never {
  throw new ConflictException('账簿或卡片已变化，请刷新并重新选择。')
}
export function change(row: LedgerChoice, action: Operation, data: Record<string, unknown>, items: Option[]): Choice {
  const parsed = fields.safeParse(data)
  if (!parsed.success) throw new BadRequestException('请检查选择内容。')
  const input = parsed.data
  const v = row.value
  if (row.version !== Number(input.version) || v.status !== 'pending') stale()
  if (action === 'cancel') return { ...v, choice: undefined, status: 'cancelled', search: '' }
  const chosen = items.find((o) => o.ref === v.choice?.book)
  if (action === 'back') return { ...v, choice: undefined }
  if (action === 'confirm') {
    if (
      !v.choice ||
      !chosen ||
      chosen.revision !== v.choice.revision ||
      !chosen.months.some((m) => m.period === v.choice?.period)
    )
      stale()
    return { ...v, status: 'submitted', search: '' }
  }
  if (action === 'month') {
    if (
      !chosen ||
      chosen.revision !== Number(input.revision) ||
      !input.period ||
      !chosen.months.some((m) => m.period === input.period)
    )
      stale()
    return { ...v, choice: { book: chosen.ref, period: input.period, revision: chosen.revision } }
  }
  if (chosen) stale()
  const { page, pages, rows } = visible(items, v)
  if (action === 'pick') {
    const item = rows.find((o) => o.ref === input.book)
    if (!item || !item.months.length || item.revision !== Number(input.revision)) stale()
    const period = v.requested
      ? (item.months.find((m) => m.period === v.requested)?.period ?? '')
      : item.months.at(-1)!.period
    return { ...v, choice: { book: item.ref, revision: item.revision, period } }
  }
  if (action === 'search' || action === 'reset')
    return { ...v, choice: undefined, search: action === 'search' ? (input.search ?? '') : '', page: 1 }
  const target = action === 'next' ? page + 1 : page - 1
  if (target < 1 || target > pages) stale()
  return { ...v, page: target, choice: undefined }
}

@MessageWidgetProvider(provider)
export class LedgerPicker implements IMessageWidgetProvider {
  constructor(
    @InjectRepository(LedgerChoice) private readonly rows: Repository<LedgerChoice>,
    @Inject(FinanceStore) private readonly store: Pick<FinanceStore, 'list'>
  ) {}
  bindTurn(ctx: PickerContext, appointmentId: string, role: FinanceRole) {
    // Parallel reads and the explicit selector share the same publication for this execution.
    let issued: ReturnType<LedgerPicker['issue']> | undefined
    return {
      selection: () => this.forTurn(ctx, appointmentId, role),
      issue: (period?: string, toolCallId?: string) =>
        (issued ??= this.issue(ctx, appointmentId, role, period, toolCallId))
    }
  }
  async forTurn(ctx: PickerContext, appointmentId: string, role: FinanceRole) {
    if (!ctx.threadId || !ctx.executionId) return
    const receipt = await this.rows.findOneBy({ ...owner(ctx, appointmentId), role })
    return receipt ? { ...receipt.value, widgetId: receipt.id } : undefined
  }
  async issue(ctx: PickerContext, appointmentId: string, role: FinanceRole, requested?: string, toolCallId?: string) {
    const api = ctx.runtime?.capabilities?.get(ConversationRuntimeCapability)
    if (!api || !ctx.threadId || !ctx.executionId) return { ok: false, error: 'INTERACTIVE_THREAD_REQUIRED' }
    const key = owner(ctx, appointmentId)
    let row = await this.rows.findOneBy(key)
    if (!row) {
      row = this.rows.create({
        ...key,
        id: randomUUID(),
        role,
        version: 1,
        value: { requested, toolCallId, search: '', page: 1, status: 'pending' }
      })
      await this.rows.insert(row)
    }
    if (row.role !== role || row.value.status !== 'pending') return { ok: false, error: 'SELECTION_ALREADY_FINISHED' }
    await api.publishWidget(this, { provider, widgetId: row.id })
    return { ok: true, widgetId: row.id }
  }
  async resolve(refs: readonly MessageWidgetReference[]) {
    const scope = actor()
    const result: Awaited<ReturnType<IMessageWidgetProvider['resolve']>> = []
    const items = choices(await this.store.list(scope))
    for (const ref of refs) {
      if (ref.provider !== provider) continue
      const row = await this.rows.findOneBy({ ...scope, id: ref.widgetId, threadId: ref.threadId })
      if (row)
        result.push({ messageId: ref.messageId, widget: renderLedger(row.id, row.version, row.role, row.value, items) })
    }
    return result
  }
  async act(action: Operation, ctx: WidgetActionContext) {
    const scope = actor()
    const key = { ...scope, id: ctx.widgetId, threadId: ctx.threadId }
    const row = await this.rows.findOneBy(key)
    if (!row) throw new ForbiddenException()
    const value = change(row, action, ctx.fields, choices(await this.store.list(scope)))
    const written = await this.rows.update({ ...key, version: row.version }, { value, version: row.version + 1 })
    if (written.affected !== 1) stale()
    return { refresh: 'widget' as const }
  }
}
@WidgetActionProvider(provider)
export class LedgerPickerActions implements IWidgetActionProvider {
  constructor(@Inject(LedgerPicker) private readonly picker: LedgerPicker) {}
  readonly actions = Object.fromEntries(
    names.map((name) => [name, { execute: (ctx: WidgetActionContext) => this.picker.act(name, ctx) }])
  )
}

import { randomUUID } from 'node:crypto'
import { ConflictException, ForbiddenException, Inject } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Column, Entity, Index, PrimaryColumn, type Repository } from 'typeorm'
import { tool } from '@langchain/core/tools'
import {
  ConversationRuntimeCapability,
  MessageWidgetProvider,
  WidgetActionProvider,
  pluginArtifactTableName,
  type IMessageWidgetProvider,
  type IWidgetActionProvider,
  type MessageWidgetReference,
  type WidgetActionContext
} from '@xpert-ai/plugin-sdk'
import { PROVIDER } from '../workbench.js'
import { bookLabel } from '../ledger-tools.js'
import { prepareVoucherName, type BoundPicker } from '../ledger-interaction.js'
import { displayFields } from '../tool-display.js'
import { activeSelection } from '../turn-selection.js'
import { FinanceEvidence, type ReadingContext } from './evidence.js'
import { FinanceStore } from './finance-store.js'
import { voucherBook } from './voucher-books.js'
import { actor, owner, type PickerContext } from './ledger-picker.js'
import {
  proposal,
  prepareDraft,
  voucherProvider,
  voucherActions,
  changePreview,
  renderVoucher,
  type Proposal,
  type Preview,
  type VoucherAction
} from './voucher-widget.js'
import type { FinanceScope } from './schemas.js'
import type { Book } from '../../domain/types.js'

@Entity(pluginArtifactTableName(PROVIDER, 'voucher_preview'))
@Index(['tenantId', 'organizationId', 'userId', 'executionId', 'appointmentId'], { unique: true })
export class VoucherPreview {
  @PrimaryColumn('varchar') id!: string
  @Column('varchar') tenantId!: string
  @Column('varchar') organizationId!: string
  @Column('varchar') userId!: string
  @Column('varchar') threadId!: string
  @Column('varchar') executionId!: string
  @Column('varchar') appointmentId!: string
  @Column('integer') version!: number
  @Column('simple-json') value!: Preview
}
const fail = (error: string, message: string) => ({ ok: false, executed: false, error, message })
const unknown = () => ({
  ok: false,
  executed: 'unknown',
  status: 'unknown',
  message: '请在凭证录入核对保存结果，不要重试。'
})
const stale = () => fail('STALE_LEDGER', '账簿版本或权限已变化。请重新核对，不能沿用旧确认。')
const lookup = (books: Book[], v: Preview) => books.find((b) => b.entityId === v.entityId && b.id === v.bookId)

// A widget resume carries the execution but need not repeat the original user message.
// Only reuse an anchor captured by the server on this same authenticated tool turn.
export function previewOrigin(ctx: ReadingContext) {
  if (!ctx.conversationId || !ctx.inputMessageId) return
  return { conversation: ctx.conversationId, project: ctx.projectId ?? '', message: ctx.inputMessageId }
}
export function draftTurn(ctx: ReadingContext, preview: Preview): ReadingContext | undefined {
  const source = preview.origin
  if (!source) return ctx.inputMessageId ? ctx : undefined
  if (
    source.conversation !== ctx.conversationId ||
    source.project !== (ctx.projectId ?? '') ||
    (ctx.inputMessageId && source.message !== ctx.inputMessageId)
  )
    return
  return { ...ctx, inputMessageId: source.message }
}

@MessageWidgetProvider(voucherProvider)
export class VoucherPreviews implements IMessageWidgetProvider {
  constructor(
    @InjectRepository(VoucherPreview) private readonly rows: Repository<VoucherPreview>,
    @Inject(FinanceStore) private readonly store: Pick<FinanceStore, 'list' | 'act' | 'inspect'>,
    @Inject(FinanceEvidence) private readonly evidence?: Pick<FinanceEvidence, 'emitDraft'>
  ) {}

  tool(
    ctx: PickerContext & ReadingContext,
    appointment: string,
    picker: BoundPicker,
    authorize: () => Promise<boolean>
  ) {
    return tool(
      async (input, config) => {
        const call = config?.toolCall?.id
        const api = ctx.runtime?.capabilities?.get(ConversationRuntimeCapability)
        if (!call || !api || !ctx.threadId || !ctx.executionId)
          return JSON.stringify(fail('PRIVATE_CHAT_REQUIRED', '请在林溪的个人对话中制证。'))
        try {
          if (!(await authorize())) return JSON.stringify(fail('DENIED', '总账会计任职或制单操作未获授权。'))
          const key = owner(ctx, appointment)
          const scope = actor()
          const existing = await this.rows.findOneBy(key)
          if (existing) {
            if (existing.value.toolCallId !== call)
              return JSON.stringify(fail('SESSION_USED', '本轮已有制证卡。请核对原卡，不能重复制证。'))
            const turn = draftTurn(ctx, existing.value)
            return JSON.stringify(
              await this.resume(
                scope,
                existing,
                authorize,
                async (book, period, id) =>
                  !!turn && !!this.evidence && this.evidence.emitDraft(scope, turn, book, period, id, config)
              )
            )
          }
          const data = await this.start(input, picker, scope, call)
          if (!('bookId' in data)) return JSON.stringify(data)
          const row = this.rows.create({
            ...key,
            id: randomUUID(),
            version: 1,
            value: { ...data, origin: previewOrigin(ctx) }
          })
          await this.rows.insert(row)
          try {
            await api.publishWidget(this, { provider: voucherProvider, widgetId: row.id })
            return JSON.stringify(this.wait(row))
          } catch {
            return JSON.stringify(
              fail('PREVIEW_PUBLICATION_UNKNOWN', '卡片发布结果未知，未写入账簿。请检查当前会话，勿重复发卡。')
            )
          }
        } catch (e) {
          return JSON.stringify(e instanceof ForbiddenException ? fail('DENIED', '用户或会话授权失效。') : unknown())
        }
      },
      {
        ...displayFields(prepareVoucherName, { zh_Hans: '拟制凭证 · 确认草稿', en_US: 'Preview voucher draft' }),
        schema: proposal,
        description:
          '私聊新增一张日常凭证草稿。直接传用户原话中的企业及账簿名，允许简称或省略。若返回 candidates，按线索自行选一个 ref 和 revision 继续拟稿，无需单独选账。仅在用户确认账簿和分录后才保存，不送审、不记账。取消或结果未知时不得重复调用。'
      }
    )
  }

  private wait(row: VoucherPreview) {
    return { ok: true, status: 'awaiting_selection', executed: false, widgetId: row.id }
  }
  private async start(input: Proposal, picker: BoundPicker, scope: FinanceScope, toolCallId: string) {
    const quoted = activeSelection.getStore()
    const receipt = await picker.selection()
    if (receipt && receipt.status !== 'submitted') return fail('SELECTION_INCOMPLETE', '尚未完成选账或已取消，未制证。')
    const choice = receipt?.choice
    const period = input.date.slice(0, 7)
    if (
      quoted === 'conflict' ||
      (choice &&
        quoted &&
        (choice.book !== quoted.book || choice.period !== quoted.period || choice.revision !== quoted.revision))
    )
      return fail('SELECTION_CONFLICT', '账簿引用冲突，请重新指定。')
    const selection = choice ?? quoted
    const resolved = voucherBook(await this.store.list(scope), period, input, selection)
    if (!('target' in resolved) || !resolved.target) return resolved
    const b = resolved.target
    const form = { date: input.date, summary: input.summary, evidence: input.evidence, entries: input.entries }
    const result = prepareDraft(b, period, form)
    if ('error' in result) return fail('CHECK_DRAFT', result.error)
    return {
      toolCallId,
      bookId: b.id,
      entityId: b.entityId,
      revision: b.revision,
      form,
      period,
      source: selection ? ('bound' as const) : ('suggested' as const),
      status: 'preview' as const
    }
  }
  private async update(row: VoucherPreview, value: Preview) {
    const result = await this.rows.update(
      {
        id: row.id,
        version: row.version,
        userId: row.userId,
        tenantId: row.tenantId,
        organizationId: row.organizationId
      },
      { version: row.version + 1, value }
    )
    if (result.affected !== 1) throw new ConflictException('卡片已更新，请勿重复操作。')
    return { ...row, version: row.version + 1, value }
  }

  // Only a resumed tool in this exact execution can consume the stored, versioned confirmation.
  // Model arguments and action payloads are never sent to the ledger as commands.
  async resume(
    scope: FinanceScope,
    row: VoucherPreview,
    authorize: () => Promise<boolean>,
    deliver?: (book: Book, period: string, id: string) => Promise<boolean>
  ) {
    const v = row.value
    if (v.status === 'choosing' || v.status === 'preview' || v.status === 'editing') return this.wait(row)
    if (v.status === 'cancelled') return fail('CANCELLED', '用户已取消，未制证，请勿重试。')
    if (v.status === 'failed') return fail('NOT_SAVED', v.error ?? '未保存。')
    const book = lookup(await this.store.list(scope), v)
    if (!book || (book.team?.as && book.team.as !== 'prepare')) return stale()
    const target = { bookId: v.bookId, entityId: v.entityId }
    const requestId = 'chat-voucher:' + row.id
    const saved = (revision: number) => ({
      ok: true,
      status: 'saved',
      executed: true,
      book: bookLabel(book),
      period: v.period,
      revision,
      date: v.form.date,
      summary: v.form.summary,
      entries: v.form.entries,
      message: '已按本人确认的最终分录保存一张草稿。未送审、未编号、未记账。'
    })
    if (v.status === 'saved' && v.savedRevision !== undefined) return saved(v.savedRevision)
    // The ledger receipt, never a model argument or a human label, identifies the persisted draft.
    // Consume the card once before delivery. A presentation failure must not replay the command.
    const finish = async (current: VoucherPreview, updated: Book, revision: number, createdDraftId?: string) => {
      await this.update(current, { ...v, status: 'saved', savedRevision: revision })
      if (!deliver) return saved(revision)
      let emitted = false
      try {
        const id =
          createdDraftId ??
          (await this.store.inspect(scope, { ...target, revision, lookup: requestId })).inspection?.saved
            ?.createdDraftId
        if (id && updated.revision === revision && (await authorize())) emitted = await deliver(updated, v.period, id)
      } catch {
        // The draft is already committed. Leave an explicit manual lookup path for this turn.
      }
      return {
        ...saved(revision),
        resourceCard: emitted ? 'emitted' : 'unconfirmed',
        next: emitted
          ? '可点击凭证草稿卡打开。'
          : '草稿已保存，卡片送达未确认。请在凭证录入按日期和摘要查找，勿重复制证。'
      }
    }
    if (v.status === 'saving') {
      const { inspection } = await this.store.inspect(scope, { ...target, revision: v.revision, lookup: requestId })
      if (!inspection?.saved) return unknown()
      return finish(row, book, inspection.saved.revision, inspection.saved.createdDraftId)
    }
    if (v.status !== 'confirmed' || book.revision !== v.revision || !(await authorize())) return stale()
    const result = prepareDraft(book, v.period, v.form)
    if ('error' in result) return fail('CHECK_DRAFT', result.error)
    const saving = await this.update(row, { ...v, status: 'saving' })
    const outcome = await this.store.act(scope, 'runCommand', {
      ...target,
      requestId,
      expectedRevision: v.revision,
      periodId: v.period,
      locale: 'zh-CN',
      command: { type: 'save', draft: result.draft, submit: false }
    })
    if (!outcome.ok) {
      if (outcome.code === 'unknown') return unknown()
      await this.update(saving, { ...v, status: 'failed', error: outcome.message })
      return fail(outcome.code, outcome.message)
    }
    return finish(saving, outcome.book, outcome.book.revision)
  }

  async resolve(refs: readonly MessageWidgetReference[]) {
    const scope = actor()
    const result: Awaited<ReturnType<IMessageWidgetProvider['resolve']>> = []
    const books = await this.store.list(scope)
    for (const ref of refs) {
      if (ref.provider !== voucherProvider) continue
      const row = await this.rows.findOneBy({ ...scope, id: ref.widgetId, threadId: ref.threadId })
      if (row)
        result.push({
          messageId: ref.messageId,
          widget: renderVoucher(row.id, row.version, row.value, lookup(books, row.value), books)
        })
    }
    return result
  }
  async act(action: VoucherAction, ctx: WidgetActionContext) {
    const scope = actor()
    const row = await this.rows.findOneBy({ ...scope, id: ctx.widgetId, threadId: ctx.threadId })
    if (!row) throw new ForbiddenException()
    const books = action === 'cancel' ? [] : await this.store.list(scope)
    const book = lookup(books, row.value)
    await this.update(row, changePreview(row.value, row.version, action, ctx.fields, book, books))
    return { refresh: 'widget' as const }
  }
}

@WidgetActionProvider(voucherProvider)
export class VoucherPreviewActions implements IWidgetActionProvider {
  constructor(@Inject(VoucherPreviews) private readonly previews: VoucherPreviews) {}
  readonly actions = Object.fromEntries(
    voucherActions.map((name) => [name, { execute: (ctx: WidgetActionContext) => this.previews.act(name, ctx) }])
  )
}

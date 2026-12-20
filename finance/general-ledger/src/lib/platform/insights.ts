import { Injectable, ForbiddenException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { agentEventDigest } from '@xpert-ai/plugin-sdk'
import { tool } from '@langchain/core/tools'
import { changeSummary, displayFields } from '../tool-display.js'
import { In, type Repository } from 'typeorm'
import { z } from 'zod'
import { subjects, insightToolName, type InsightView } from '../insight-model.js'
import type { FinanceRole } from '../roles.js'
import type { FinanceScope } from './schemas.js'
import type { ReadingContext } from './evidence.js'
import { FinanceInsight, Evidence } from './activity.entity.js'
import { authorizedBook } from './authorized-book.js'

const text = (max: number) => z.string().trim().min(1).max(max)
const input = z
  .object({
    period: z.string().regex(/^\d{4}-\d{2}$/),
    subject: text(30),
    title: text(64),
    finding: text(750),
    recommendation: text(400).optional(),
    proposedTask: text(160).optional(),
    priority: z.enum(['low', 'normal', 'high']),
    evidenceRefs: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .min(1)
      .max(8)
  })
  .strict()
const lookup = z.object({ bookId: text(128), revision: z.number().int().nonnegative() }).strict()
const decision = lookup
  .extend({ id: text(64), observed: text(40), decision: z.enum(['accepted', 'resolved', 'dismissed']) })
  .strict()
type Principal = FinanceScope & { assistant: string; role: FinanceRole; project: string }
const denied = () => {
  throw new ForbiddenException('FINANCE_INSIGHT_DENIED')
}
const unavailable = (reason: string) => ({ ok: false, executed: false, reason })
type Context = {
  actor: Principal
  appointment: string
  execution: string
  conversation: string
  inputAnchor: string
  receipt?: string
}

@Injectable()
export class FinanceInsights {
  constructor(@InjectRepository(FinanceInsight) private readonly rows: Repository<FinanceInsight>) {}
  async submit(context: Context, raw: unknown) {
    const { actor, appointment, execution, conversation, inputAnchor, receipt = '' } = context
    const parsed = input.safeParse(raw)
    if (
      !parsed.success ||
      !actor.assistant ||
      !appointment ||
      !execution ||
      (!receipt && (!conversation || !inputAnchor))
    )
      return unavailable('缺少受信执行上下文或字段不完整')
    const { period, subject, evidenceRefs, ...content } = parsed.data
    if (!subjects[actor.role].some((key) => key === subject)) return unavailable('请选择当前岗位负责的主题')
    const { role, project, assistant, ...scope } = actor
    const ids = [...new Set(evidenceRefs)]
    const facts = await this.rows.manager.findBy(Evidence, {
      ...scope,
      role,
      project,
      execution,
      conversation,
      inputAnchor,
      receipt,
      id: In(ids)
    })
    if (
      facts.length !== ids.length ||
      !facts.some((e) => e.period === period) ||
      facts.some((e) => e.period > period || e.operation === 'scenario')
    )
      return unavailable('需引用同一执行中对目标期间的真实查账结果，请检查 evidence.observationRefs')
    const { bookId, revision } = facts[0]
    const row = await authorizedBook(this.rows.manager, scope, bookId)
    if (
      !row ||
      row.revision !== revision ||
      facts.some((e) => e.bookId !== bookId || e.revision !== revision) ||
      !row.book.periods.some((p) => p.id === period && p.status !== 'future')
    )
      return unavailable('账簿版本或授权已变化，请重新查证')
    const id = agentEventDigest([scope, assistant, role, project, appointment, bookId, period, subject])
    const existing = await this.rows.findOneBy({ ...actor, id })
    if (
      existing &&
      (existing.revision > revision ||
        existing.execution === execution ||
        (existing.revision === revision && existing.status !== 'open'))
    )
      return { ok: true, executed: false, status: existing.status, reason: '已有本次结论或本版本已处理' }
    const now = new Date().toISOString()
    const value: FinanceInsight = {
      ...actor,
      id,
      bookId,
      period,
      execution,
      appointment,
      subject,
      revision,
      content,
      evidence: ids,
      observed: now,
      updated: now,
      status: existing?.status === 'accepted' ? 'accepted' : 'open'
    }
    if (existing) {
      if (existing.status === 'accepted') value.content.proposedTask = existing.content.proposedTask
      const result = await this.rows.update({ ...actor, id, updated: existing.updated, status: existing.status }, value)
      if (result.affected !== 1) return unavailable('结论已变化，先查看最新状态')
    } else await this.rows.insert(value)
    return { ok: true, executed: true, status: value.status, period, revision }
  }
  async list(actor: Principal, books: string[]) {
    if (!books.length) return new Map<string, InsightView[]>()
    const items = await this.rows.find({ where: { ...actor, bookId: In(books) }, order: { observed: 'DESC' } })
    const grouped = new Map<string, InsightView[]>()
    if (!items.length) return grouped
    const { assistant, ...scope } = actor
    const facts = await this.rows.manager.findBy(Evidence, {
      ...scope,
      id: In([...new Set(items.flatMap((i) => i.evidence))])
    })
    const indexed = new Map(facts.map((e) => [e.id, e]))
    for (const i of items) {
      const evidence = i.evidence.flatMap((key) => {
        const e = indexed.get(key)
        return e && e.bookId === i.bookId && e.revision === i.revision && e.execution === i.execution
          ? [{ period: e.period, title: e.summary.title, rows: e.summary.rows }]
          : []
      })
      if (evidence.length !== i.evidence.length) continue
      const rows = grouped.get(i.bookId) ?? []
      rows.push({
        ...i.content,
        id: i.id,
        revision: i.revision,
        role: i.role,
        period: i.period,
        status: i.status,
        subject: i.subject,
        observed: i.observed,
        evidence
      })
      grouped.set(i.bookId, rows)
    }
    return grouped
  }
  async read(actor: Principal, raw: unknown) {
    const { bookId, revision } = lookup.parse(raw)
    if ((await authorizedBook(this.rows.manager, actor, bookId))?.revision !== revision) return denied()
    return { insights: (await this.list(actor, [bookId])).get(bookId) ?? [] }
  }
  async decide(actor: Principal, raw: unknown) {
    const { id, bookId, revision, observed, decision: status } = decision.parse(raw)
    if ((await authorizedBook(this.rows.manager, actor, bookId))?.revision !== revision) return denied()
    const where = { ...actor, id, bookId, revision, observed }
    const item = await this.rows.findOneBy(where)
    if (
      !item ||
      (!item.content.proposedTask && status === 'accepted') ||
      item.status !== (status === 'resolved' ? 'accepted' : 'open')
    )
      return denied()
    const result = await this.rows.update(
      { ...where, status: item.status },
      { status, updated: new Date().toISOString() }
    )
    return { updated: result.affected === 1 }
  }
  tool(role: FinanceRole, c: ReadingContext, identity: () => Promise<{ scope: FinanceScope; appointment: string }>) {
    return tool(
      async ({ changeSummary: _summary, ...args }) => {
        let binding
        try {
          binding = await identity()
        } catch {
          return JSON.stringify(unavailable('岗位任职或登录授权已变化'))
        }
        try {
          const result = await this.submit(
            {
              actor: { ...binding.scope, assistant: c.xpertId ?? '', role, project: c.projectId ?? '' },
              appointment: binding.appointment,
              execution: c.executionId ?? '',
              conversation: c.conversationId ?? '',
              inputAnchor: c.inputMessageId ?? '',
              receipt: c.eventReceiptId ?? ''
            },
            args
          )
          return JSON.stringify(result)
        } catch {
          return JSON.stringify({
            ok: false,
            executed: 'unknown',
            reason: '提交结果待核实，请查看工作台，不要自动重放'
          })
        }
      },
      {
        ...displayFields(insightToolName(role), { zh_Hans: '保存财务分析与建议', en_US: 'Save financial insights' }),
        schema: input.extend({ changeSummary }),
        description:
          '将本岗位真实查账的分析、建议与可选待办提交到 Finance 工作台。subject 取 ' +
          subjects[role].join(' / ') +
          '。evidenceRefs 必须来自本轮同一账簿的 evidence.observationRefs，至少包含本期依据。无需跟进时省略 proposedTask。不可代替真人决定，不提交敏感原件、人员信息或标识。'
      }
    )
  }
}

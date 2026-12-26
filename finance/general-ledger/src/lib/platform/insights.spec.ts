import 'reflect-metadata'
import { describe, it, beforeEach, afterEach, expect } from 'vitest'
import { DataSource } from 'typeorm'
import { Evidence, FinanceInsight } from './activity.entity.js'
import { FinanceInsights } from './insights.js'
import { FinanceEvidence } from './evidence.js'
import { FinanceStore, FinanceLedgerEntity } from './index.js'
import { ledgerTool } from '../ledger-tools.js'
import { jobRoles } from '../job-roles.js'
import { projectBook } from '../job-access.js'
import { businessEvents } from '../../domain/events.js'
import { aggregateRange } from '../../domain/page-data.js'
import type { Book } from '../../domain/types.js'
import { reviewWindow } from './events.js'
import { subjects } from '../insight-model.js'
import { demoBook } from '../../simulation/actions.js'

const actor = { userId: 'user', tenantId: 'test', organizationId: 'org' }
const context = {
  ...actor,
  xpertId: 'assistant',
  conversationId: 'turn',
  executionId: 'run',
  inputMessageId: 'message'
}
let db: DataSource, store: FinanceStore, service: FinanceInsights, book: Book, queryEvidence: FinanceEvidence

beforeEach(async () => {
  db = await new DataSource({
    type: 'sqljs',
    entities: [FinanceLedgerEntity, FinanceInsight, Evidence],
    synchronize: true
  }).initialize()
  store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
  service = new FinanceInsights(db.getRepository(FinanceInsight))
  queryEvidence = new FinanceEvidence(db.getRepository(Evidence))
  const result = await store.act(actor, 'createBook', {
    company: '演练示例',
    name: '主账',
    preset: true,
    sample: true,
    requestId: 'create'
  })
  if (!result.ok) throw Error(result.message)
  book = result.book
})
afterEach(async () => {
  await db.destroy()
})
describe('Verified finance insights', () => {
  it('runs a scheduled review only in the requested China-time window', () => {
    const monday = Date.parse('2026-11-02T01:00:00Z')
    expect(reviewWindow(monday - 1, ['finance.check.daily'])).toBeUndefined()
    expect(reviewWindow(monday, ['finance.check.weekly'])).toMatchObject({ day: '2026-11-02' })
    expect(reviewWindow(monday + 86400000, ['finance.check.weekly'])).toBeUndefined()
    expect(reviewWindow(monday, ['finance.voucher.posted'])).toBeUndefined()
  })
  it.each([
    ['director', 'overview'],
    ['accountant', 'receivables'],
    ['reviewer', 'review'],
    ['analyst', 'projects']
  ] as const)('binds %s to current execution and human decisions', async (role, op) => {
    const query = ledgerTool(role, () => store.list(actor), { context, store: queryEvidence, authorize: () => actor })
    const result = JSON.parse(await query.invoke({ op, period: '2026-11' }))
    expect(result).toMatchObject({ ok: true, evidence: { turnBound: true } })
    const evidenceRefs: string[] = result.evidence.observationRefs
    const user = { ...actor, role, assistant: context.xpertId, project: '' }
    const call = {
      actor: user,
      appointment: 'appointment',
      execution: context.executionId,
      conversation: context.conversationId,
      inputAnchor: context.inputMessageId
    }
    const report = {
      subject: subjects[role][0],
      period: '2026-11',
      title: '分析',
      finding: '查证结果',
      priority: 'normal' as const,
      proposedTask: '检查付款条件',
      evidenceRefs
    }
    expect(await service.submit({ ...call, execution: 'other' }, report)).toMatchObject({ executed: false })
    expect(await service.submit(call, { ...report, period: '2026-10' })).toMatchObject({ executed: false })
    const command = service.tool(role, context, async () => ({ scope: actor, appointment: 'appointment' }))
    const changeSummary = '保存本月财务核查建议'
    expect(command.schema.safeParse(report).success).toBe(false)
    for (const invalid of [' ', 'x'.repeat(161), 'first\nnext']) {
      await expect(command.invoke({ ...report, changeSummary: invalid })).rejects.toThrow()
    }
    const saved = await command.invoke({ ...report, changeSummary })
    expect(JSON.parse(saved)).toMatchObject({ executed: true })
    expect(saved).not.toContain(changeSummary)
    expect(JSON.parse(await command.invoke({ ...report, changeSummary: 'Save monthly review' }))).toMatchObject({
      executed: false
    })
    const target = { bookId: book.id, revision: book.revision }
    const { insights } = await service.read(user, target)
    expect(insights).toHaveLength(1)
    expect(JSON.stringify(insights)).not.toContain(changeSummary)
    expect(insights[0].evidence.length).toBeGreaterThan(0)
    const { id, observed } = insights[0]
    const approve = { ...target, id, observed, decision: 'accepted' }
    await expect(service.decide({ ...user, userId: 'other' }, approve)).rejects.toThrow()
    await expect(service.decide(user, { ...approve, revision: 0 })).rejects.toThrow()
    await expect(service.decide(user, { ...approve, decision: 'resolved' })).rejects.toThrow()
    expect((await service.read({ ...user, assistant: 'other' }, target)).insights).toHaveLength(0)
    expect(await service.decide(user, approve)).toEqual({ updated: true })
    await expect(service.decide(user, approve)).rejects.toThrow()
    expect(await service.decide(user, { ...approve, decision: 'resolved' })).toEqual({ updated: true })
    expect((await service.read(user, target)).insights[0].status).toBe('resolved')
    expect((await store.list(actor))[0].revision).toEqual(book.revision)
  })
  it('binds an event without a user message to its exact receipt and never reuses it as a chat turn', async () => {
    const event = { ...context, inputMessageId: undefined, conversationId: undefined, eventReceiptId: 'scheduled' }
    const query = ledgerTool('director', () => store.list(actor), {
      context: event,
      store: queryEvidence,
      authorize: () => actor
    })
    const result = JSON.parse(await query.invoke({ op: 'overview', period: '2026-11' }))
    expect(result.evidence).not.toHaveProperty('available')
    const input = {
      subject: 'performance',
      period: '2026-11',
      title: '检查',
      finding: '核查',
      priority: 'normal' as const,
      evidenceRefs: result.evidence.observationRefs
    }
    const submit = (eventReceiptId?: string) =>
      service
        .tool('director', { ...event, eventReceiptId }, async () => ({ scope: actor, appointment: 'appointment' }))
        .invoke({ ...input, changeSummary: '保存订阅核查建议' })
    expect(JSON.parse(await submit('another'))).toMatchObject({ executed: false })
    expect(JSON.parse(await submit())).toMatchObject({ executed: false })
    expect(JSON.parse(await submit('scheduled'))).toMatchObject({ executed: true })
  })
  it('projects signed reports and year totals without disclosing sources, voucher labels or payroll', () => {
    const b = demoBook('zh-CN')
    const data = projectBook(b, 'analyst', 'analysis')
    const months = Object.values(data.dashboard!).map((p) => p.analysis!)
    const report = aggregateRange(months, '2026-11', 'year')
    expect(report.profit).toBe(800000)
    expect(report.cash).toBe(590000)
    expect(report.lines).toHaveLength(0)
    expect(projectBook(b, 'director', 'overview').dashboard!['2026-11'].daily!.reduce((a, b) => a + b)).toBe(890000)
    const projected = projectBook(b, 'analyst', 'reports')
    const signed = projected.dashboard!['2026-10'].statements!
    expect(signed.version).toBe(1)
    expect(signed.income.find((row) => row.id === 'profit')?.current).toBe(500000)
    expect(projected.periods.find((p) => p.id === '2026-10')?.postedVoucherCount).toBe(
      b.periods.find((p) => p.id === '2026-10')?.vouchers.filter((v) => v.status === 'posted').length
    )
    expect(projected.periods.find((p) => p.id === '2026-10')?.vouchers).toEqual([])
    expect(JSON.stringify(projected)).not.toContain('R03-P')
    expect(projected.payroll).toBeUndefined()
    const solo = demoBook('zh-CN')
    solo.workflowMode = 'solo'
    delete solo.team
    solo.monthCloseProjectId = '818ad6ba-7192-45d7-bf8b-17eabafa586b'
    expect(projectBook(solo, 'solo', 'close').monthCloseProjectId).toBe(solo.monthCloseProjectId)
    expect(() => projectBook(b, 'analyst', 'journal')).toThrow()
    expect(() =>
      projectBook(b, 'director', 'overview', { ...jobRoles[0].access.views[0].pages[0], projection: 'forged' })
    ).toThrow()
  })
  it('emits only real state transitions', () => {
    const before = demoBook('zh-CN')
    const v = before.periods[1].vouchers[0]
    v.status = 'draft'
    const after = structuredClone(before)
    after.revision++
    after.periods[1].vouchers[0].status = 'pending'
    expect(businessEvents(before, after).map((e) => e.type)).toEqual(['finance.voucher.submitted'])
    const rejected = structuredClone(after)
    rejected.revision++
    rejected.periods[1].vouchers[0].status = 'returned'
    expect(businessEvents(after, rejected).map((e) => e.type)).toEqual(['finance.voucher.rejected'])
    const skip = structuredClone(rejected)
    skip.revision++
    expect(businessEvents(rejected, skip)).toEqual([])
  })
})

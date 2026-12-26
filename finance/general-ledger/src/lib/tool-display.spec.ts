import { toolReceipt } from '../testing/tool-receipt.js'
import 'reflect-metadata'
import { describe, expect, it, vi, afterEach } from 'vitest'
import { HumanMessage } from '@langchain/core/messages'
import { hasPrivateQuestion } from './turn-selection.js'
import { DataSource } from 'typeorm'
import { z } from 'zod'
import { DefaultRuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { roleRuntime } from '../testing/role-runtime.js'
import { bindings, roleKeys } from './capabilities.js'
import { jobRoles } from './job-roles.js'
import { financeMiddlewares } from './provider.js'
import { FinanceLedgerEntity, FinanceStore } from './platform/index.js'
import { FinanceInsights } from './platform/insights.js'
import { FinanceInsight } from './platform/activity.entity.js'
import { VoucherPreview, VoucherPreviews } from './platform/voucher-preview.js'
import { LedgerChoice, LedgerPicker } from './platform/ledger-picker.js'
import { CloseProject } from './month-close/project.js'
import { MonthCloseService } from './month-close/service.js'
import { monthCloseTool } from './month-close/tools.js'
import { ledgerToolName } from './ledger-tools.js'
import { insightToolName } from './insight-model.js'
import { monthCloseToolName } from './month-close/service.js'
import { calculators } from './calculators.js'

// Exercise the tools the middleware actually returns without using a live ledger.
const db = new DataSource({ type: 'sqljs' })
const store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
const picker = new LedgerPicker(db.getRepository(LedgerChoice), store)
const previews = new VoucherPreviews(db.getRepository(VoucherPreview), store)
const insights = new FinanceInsights(db.getRepository(FinanceInsight))
const close = new MonthCloseService(new CloseProject(store, new DefaultRuntimeCapabilityRegistry()))
const context = {
  tenantId: 'tenant',
  organizationId: 'org',
  userId: 'person',
  conversationId: 'chat',
  executionId: 'execution',
  threadId: 'thread',
  xpertId: 'assistant'
}
const title = z.object({ zh_Hans: z.string().regex(/[\u4e00-\u9fff]/), en_US: z.string().regex(/^[A-Z]/) })
const metadata = z.object({
  toolName: title,
  toolDisplay: z.object({ tool: z.string(), title: z.function().args(z.unknown()).returns(title) })
})

describe('Finance ChatKit titles', () => {
  it.each(roleKeys)('%s exposes localized titles for every authorized operation', async (role) => {
    const definition = jobRoles.find((d) => d.key === role)!
    const runtime = roleRuntime(async () => ({
      pluginName: '@xpert-ai/plugin-finance',
      appName: 'finance',
      roleKey: role,
      appointmentId: 'appointment',
      access: definition.access
    }))
    const strategy = financeMiddlewares
      .map((M) => new M(store, undefined, close, picker, insights, previews))
      .find((m) => m.meta.name === bindings[role].provider)!
    const { tools = [] } = await strategy.createMiddleware({}, { ...context, runtime })
    expect(tools.map((t) => t.name).sort()).toEqual(
      strategy
        .getToolNames()
        .filter(
          (name) =>
            name !== monthCloseToolName(role) &&
            !(role === 'director' && name === monthCloseToolName('solo'))
        )
        .sort()
    )
    expect(tools).toHaveLength(role === 'accountant' ? 5 : 4)
    expect(tools.map((t) => t.name)).not.toContain(monthCloseToolName(role))
    const event = await strategy.createMiddleware({}, { ...context, runtime, eventReceiptId: 'event' })
    expect(event.tools?.some((t) => t.name === 'finance_prepare_voucher')).toBe(false)
    for (const t of tools) {
      const display = metadata.parse(t.metadata)
      expect(display.toolDisplay.tool).toBe(t.name)
      const operations = definition.access.tools.find((d) => d.toolName === t.name)!.operations
      expect(operations.length).toBeGreaterThan(0)
      for (const op of operations) {
        const resolved = display.toolDisplay.title({ op, book: 'private', changeSummary: 'private', title: 'private' })
        expect(JSON.stringify(resolved)).not.toMatch(/private|finance_/)
        if (t.name === ledgerToolName(role) && op === 'overview') expect(resolved.zh_Hans).toBe('查询经营概览')

        if (t.name === insightToolName(role)) expect(resolved.en_US).toBe('Save financial insights')
        if (t.name === bindings.analyst.tool) expect(resolved.zh_Hans).toBe('分析毛利变动')
      }
    }
    expect(calculators[role]().schema.keyof().options).not.toContain('changeSummary')
  })

  it('validates summaries before a month-end write and only offers start to the director', async () => {
    const authorize = async () => {
      throw Error('should not reach the service')
    }
    const director = monthCloseTool('director', close, context, authorize, 'start')
    const analyst = monthCloseTool('analyst', close, context, authorize)
    const start = { op: 'start' as const, period: '2026-11' }
    expect(toolReceipt(await director.invoke(start))).toMatchObject({ executed: false, code: 'INVALID_INPUT' })
    const error = await director.invoke({ type: 'tool_call', id: 'wrong-start', name: director.name, args: start })
    expect(error).toMatchObject({ status: 'error', tool_call_id: 'wrong-start' })
    expect(toolReceipt(error)).toMatchObject({ executed: false, code: 'INVALID_INPUT' })
    for (const changeSummary of ['  ', 'x'.repeat(161), 'A\nB']) {
      await expect(director.invoke({ ...start, changeSummary })).rejects.toThrow()
    }
    expect(director.schema.safeParse({ ...start, changeSummary: 'Start the November close' }).success).toBe(true)
    expect(analyst.schema.safeParse({ ...start, changeSummary: 'Start the November close' }).success).toBe(false)
  })
})

describe('Finance scopes tool definitions to this execution', () => {
  afterEach(() => vi.restoreAllMocks())
  const strategy = financeMiddlewares
    .map((M) => new M(store, undefined, close, picker, insights, previews))
    .find((m) => m.meta.name === bindings.director.provider)!
  const def = jobRoles.find((j) => j.key === 'director')!
  function instance(tools = def.access.tools) {
    return roleRuntime(async () => ({
      pluginName: '@xpert-ai/plugin-finance',
      appName: 'finance',
      roleKey: 'director',
      appointmentId: 'appointment',
      access: { ...def.access, tools }
    }))
  }
  const runtime = instance()
  const ledger = ledgerToolName('director')
  const monthly = monthCloseToolName('director')
  async function offered(extra: Partial<Parameters<typeof strategy.createMiddleware>[1]> = {}) {
    const { tools = [] } = await strategy.createMiddleware({}, { ...context, runtime, ...extra })
    return (name: string) => {
      const t = tools.find((t) => t.name === name)
      if (!t) return []
      const schema = z.object({ shape: z.object({ op: z.object({ options: z.array(z.string()) }) }) }).parse(t.schema)
      return schema.shape.op.options
    }
  }
  it('offers progress for a private question, start only with specific project authorization', async () => {
    expect((await offered())(ledger)).toContain('close_status')
    const projectId = 'project'
    vi.spyOn(close, 'isManaged').mockResolvedValue(false)
    const start = vi.spyOn(close, 'canStart').mockResolvedValue(false)
    expect((await offered({ projectId }))(monthly)).toEqual([])
    start.mockResolvedValue(true)
    const visible = await offered({ projectId })
    expect(visible(monthly)).toEqual(['start'])
    expect(visible(ledger)).toContain('close_status')
  })
  it('limits SOP work to read and submit, without a private progress query', async () => {
    vi.spyOn(close, 'isManaged').mockResolvedValue(true)
    const start = vi.spyOn(close, 'canStart')
    const visible = await offered({ projectId: 'managed' })
    expect(visible(monthly)).toEqual(['read', 'submit'])
    expect(visible(ledger)).not.toContain('close_status')
    expect(start).not.toHaveBeenCalled()
  })
  it('omits management operations on event, group, and non-personal invocations', async () => {
    const tools = new Map([['send_group_message', calculators.director()]])
    for (const scoped of [
      await offered({ tools }),
      await offered({ eventReceiptId: 'event' }),
      await offered({ callerType: 'project_agent' }),
      await offered({ conversationId: undefined })
    ]) {
      expect(scoped(ledger)).not.toContain('close_status')
      expect(scoped(ledger)).toContain('overview')
      expect(scoped(monthly)).toEqual([])
    }
    expect(hasPrivateQuestion([])).toBe(false)
    expect(hasPrivateQuestion([new HumanMessage('progress')])).toBe(true)
    expect(hasPrivateQuestion([new HumanMessage('group\n\nAddressed input to handle now: {}')])).toBe(false)
  })
  it('does not construct an empty schema after context filtering', async () => {
    const grants = def.access.tools.map((t) => (t.toolName === ledger ? { ...t, operations: ['close_status'] } : t))
    expect((await offered({ eventReceiptId: 'event', runtime: instance(grants) }))(ledger)).toEqual([])
  })
})

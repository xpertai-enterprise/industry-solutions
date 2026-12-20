import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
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
    expect(tools.map((t) => t.name).sort()).toEqual(strategy.getToolNames().sort())
    expect(tools).toHaveLength(role === 'accountant' ? 6 : 5)
    const event = await strategy.createMiddleware({}, { ...context, runtime, eventReceiptId: 'event' })
    expect(event.tools?.some(t => t.name === 'finance_prepare_voucher')).toBe(false)
    for (const t of tools) {
      const display = metadata.parse(t.metadata)
      expect(display.toolDisplay.tool).toBe(t.name)
      const operations = definition.access.tools.find((d) => d.toolName === t.name)!.operations
      expect(operations.length).toBeGreaterThan(0)
      for (const op of operations) {
        const resolved = display.toolDisplay.title({ op, book: 'private', changeSummary: 'private', title: 'private' })
        expect(JSON.stringify(resolved)).not.toMatch(/private|finance_/)
        if (t.name === ledgerToolName(role) && op === 'overview') expect(resolved.zh_Hans).toBe('查询经营概览')
        if (t.name === monthCloseToolName(role))
          expect(resolved.zh_Hans).toBe({ read: '查询月结任务', submit: '提交月结核查结果', start: '启动月结流程' }[op])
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
    const director = monthCloseTool('director', close, context, authorize)
    const analyst = monthCloseTool('analyst', close, context, authorize)
    const start = { op: 'start' as const, period: '2026-11' }
    expect(JSON.parse(await director.invoke(start))).toMatchObject({ executed: false, code: 'INVALID_INPUT' })
    for (const changeSummary of ['  ', 'x'.repeat(161), 'A\nB']) {
      await expect(director.invoke({ ...start, changeSummary })).rejects.toThrow()
    }
    expect(director.schema.safeParse({ ...start, changeSummary: 'Start the November close' }).success).toBe(true)
    expect(analyst.schema.safeParse({ ...start, changeSummary: 'Start the November close' }).success).toBe(false)
  })
})

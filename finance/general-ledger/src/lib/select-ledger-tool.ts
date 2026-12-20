import { tool } from '@langchain/core/tools'
import { z } from 'zod'
import type { ToolDisplayDeclaration } from '@xpert-ai/contracts'
import type { Book } from '../domain/types.js'
import type { FinanceRole } from './roles.js'
import { bookLabel } from './ledger-tools.js'
import { activeSelection } from './turn-selection.js'
import {
  type BoundPicker,
  offerSelection,
  selectionDenied,
  selectionWait,
  selectLedgerName
} from './ledger-interaction.js'

const schema = z
  .object({
    period: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional()
      .describe('用户指定的建议会计期间 YYYY-MM，最终以卡片确认为准。')
  })
  .strict()

const display: ToolDisplayDeclaration = {
  tool: selectLedgerName,
  title: () => ({ zh_Hans: '选择账簿与期间', en_US: 'Select ledger and period' })
}

export function selectLedgerTool(
  role: FinanceRole,
  readBooks: () => Promise<Book[]>,
  canSelect: () => Promise<boolean>,
  picker: BoundPicker
) {
  const select = tool(
    async ({ period }, config) => {
      const reply = (data: object) =>
        JSON.stringify({ source: 'personal_practice_ledger', role, writes: false, ...data })
      const fail = (error: string) => reply({ ok: false, executed: false, error })
      if (activeSelection.getStore()) return fail('SELECTION_CONFLICT')
      const denied = await selectionDenied(canSelect)
      if (denied) return reply(denied)
      try {
        const receipt = await picker.selection()
        const wait = selectionWait(receipt)
        if (wait) return reply(wait)
        const books = await readBooks()
        if (!receipt) return reply(await offerSelection(picker, books, period, config?.toolCall?.id))
        if (receipt.status !== 'submitted' || !receipt.choice) return fail('SELECTION_UNAVAILABLE')
        const choice = receipt.choice
        const matches = books.filter((item) => bookLabel(item).ref === choice.book)
        const book = matches[0]
        if (matches.length !== 1 || !book.active) return fail('BOOK_UNAVAILABLE')
        if (book.revision !== choice.revision) return fail('REVISION_CHANGED')
        if (!book.periods.some((p) => p.id === choice.period && p.status !== 'future'))
          return fail('PERIOD_UNAVAILABLE')
        const selected = bookLabel(book)
        return reply({
          ok: true,
          status: 'selected',
          selectionOnly: true,
          book: selected,
          confirmation: `企业「${selected.company}」 · 账簿「${selected.name}」 · 会计期间 ${choice.period}`,
          period: choice.period,
          revision: choice.revision,
          userSelection: choice,
          followUp: choice
        })
      } catch {
        return fail('SCOPE_UNAVAILABLE')
      }
    },
    {
      name: selectLedgerName,
      schema,
      description:
        '用户主动要求选择、更换账套、账簿或会计期间时使用。展示可搜索、可翻页的授权选择卡并等待本人确认，只返回选定范围。告知用户选择结果时，按 confirmation 完整说明企业、账簿名称与期间。无需提供候选项或先列目录。用户直接要求查账时使用对应查询，查询自身支持缺少范围时发卡。'
    }
  )
  select.metadata = { ...select.metadata, toolDisplay: display }
  return select
}

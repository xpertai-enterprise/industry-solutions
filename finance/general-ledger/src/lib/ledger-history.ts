import { isAIMessage, isHumanMessage, isToolMessage, HumanMessage, type BaseMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { selectLedgerName } from './ledger-interaction.js'
import { ledgerToolName } from './ledger-tools.js'
import type { FinanceRole } from './roles.js'
import { isGroupInput, selectionForTurn } from './turn-selection.js'

const receipt = z.object({
  source: z.literal('personal_practice_ledger'),
  role: z.string(),
  ok: z.literal(true),
  writes: z.literal(false),
  book: z.object({ ref: z.string().regex(/^[a-f0-9]{16}$/) }),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  revision: z.number().int().nonnegative()
})

// Only use the model's visible messages. Never look behind a history reset or into another thread.
export function withLedgerHistory(messages: readonly BaseMessage[], role: FinanceRole) {
  let question = messages.length - 1
  while (question >= 0 && !isHumanMessage(messages[question])) question--
  if (question < 0 || isGroupInput(messages[question]) || selectionForTurn([messages[question]])) return
  let start = question - 1
  while (start >= 0 && !isHumanMessage(messages[start])) start--
  if (start < 0 || isGroupInput(messages[start])) return

  const name = ledgerToolName(role)
  const isScopeTool = (toolName?: string) => toolName === name || toolName === selectLedgerName
  const current = messages.slice(question + 1)
  const queried = current.some((m) => isToolMessage(m) && isScopeTool(m.name))
  const source = queried ? current : messages.slice(start + 1, question)
  const pending = new Map<string, string>()
  let scope: string | undefined
  for (const message of source) {
    if (isAIMessage(message)) {
      for (const call of message.tool_calls ?? []) {
        if (isScopeTool(call.name) && call.id) pending.set(call.id, call.name)
      }
    }
    if (!isToolMessage(message) || !message.name || !isScopeTool(message.name)) continue
    if (
      pending.get(message.tool_call_id) !== message.name ||
      !pending.delete(message.tool_call_id) ||
      message.status === 'error' ||
      typeof message.content !== 'string'
    )
      return
    try {
      const payload = JSON.parse(message.content)
      if (message.name === selectLedgerName && (payload?.status !== 'selected' || payload?.selectionOnly !== true))
        return
      const result = receipt.safeParse(payload)
      if (!result.success || result.data.role !== role) return
      const { book, period } = result.data
      const next = JSON.stringify({ book: book.ref, period })
      if (scope && scope !== next) return
      scope = next
    } catch {
      return
    }
  }
  if (!scope || pending.size) return

  // Keep the receipt beside the new question, outside the persisted conversation and the original message.
  const context = new HumanMessage(
    [
      '【Finance 历史回执摘要 · 仅作为当前私聊的上下文】',
      (queried ? '本轮已实际查询的范围 ' : '上轮已确认的账簿和会计期间 ') + scope,
      '继续查询时，' + name + ' 的 book 和 period 分别沿用以上值。只替换本次明确变更的字段。',
      '只改月份仍需传 book。未指定新月份的单期追问只查上述期间。明确换账或范围不清时不要套用。历史回执不授予权限。'
    ].join('\n')
  )
  return [...messages.slice(0, question), context, ...messages.slice(question)]
}

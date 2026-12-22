import { isAIMessage, isBaseMessage, isHumanMessage, isToolMessage, type BaseMessage } from '@langchain/core/messages'
import { z } from 'zod'
import { isGroupInput } from './turn-selection.js'
import { selectLedgerName } from './ledger-interaction.js'
import type { FinanceRole } from './roles.js'

type Label = { name: string; company: string; ref: string }

const receipt = z.object({
  source: z.literal('personal_practice_ledger'),
  role: z.string(),
  ok: z.literal(true),
  writes: z.literal(false),
  book: z.object({ ref: z.string().regex(/^[a-f0-9]{16}$/) }),
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  revision: z.number().int().nonnegative(),
  selectionOnly: z.boolean().optional(),
  status: z.string().optional()
})

export function bookCaption(value: string) {
  return value.trim().replace(/\s*·\s*/g, ' · ')
}

type Scope = { book: string; period: string }

const directory = receipt.pick({ source: true, role: true, ok: true, writes: true }).extend({
  purpose: z.literal('directory_only')
})

// A paired directory is neutral. It cannot supply a choice or invalidate a separate confirmed read.
function lastRead(messages: BaseMessage[], tool: string, role: FinanceRole): Scope | undefined {
  const pending = new Map<string, boolean>()
  let scope: Scope | undefined
  for (const message of messages) {
    if (isAIMessage(message)) {
      for (const call of message.tool_calls ?? []) {
        if (call.name !== tool && call.name !== selectLedgerName) continue
        if (!call.id) return
        const key = call.name + ':' + call.id
        if (pending.has(key)) return
        pending.set(key, call.name === tool && call.args?.op === 'books')
      }
    }
    if (!isToolMessage(message) || (message.name !== tool && message.name !== selectLedgerName)) continue
    const key = message.name + ':' + message.tool_call_id
    const listing = pending.get(key)
    if (!pending.delete(key) || message.status === 'error' || typeof message.content !== 'string') return
    try {
      const data: unknown = JSON.parse(message.content)
      if (listing) {
        const result = directory.safeParse(data)
        if (!result.success || result.data.role !== role) return
        continue
      }
      const parsed = receipt.safeParse(data)
      if (!parsed.success || parsed.data.role !== role) return
      if (message.name === selectLedgerName && (!parsed.data.selectionOnly || parsed.data.status !== 'selected')) return
      const { book, period } = parsed.data
      if (scope && (scope.book !== book.ref || scope.period !== period)) return
      scope = { book: book.ref, period }
    } catch {
      return
    }
  }
  return pending.size ? undefined : scope
}

function currentQuestion(state: unknown, role: FinanceRole, tool: string) {
  if (!state || typeof state !== 'object' || !('messages' in state)) return
  const messages = state.messages
  if (!Array.isArray(messages) || !messages.every(isBaseMessage)) return
  let index = messages.length - 1
  while (index >= 0 && !isHumanMessage(messages[index])) index--
  const human = messages[index]
  if (!human || isGroupInput(human)) return
  const text = bookCaption(
    typeof human.content === 'string'
      ? human.content
      : human.content
          .map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
          .join('\n')
  )
  let prev = index - 1
  while (prev >= 0 && !isHumanMessage(messages[prev])) prev--
  const previous =
    prev >= 0 && !isGroupInput(messages[prev]) ? lastRead(messages.slice(prev + 1, index), tool, role) : undefined
  return { text, previous }
}

const quotes = new Map([
  ['「', '」'],
  ['『', '』'],
  ['“', '”'],
  ['"', '"'],
  ['《', '》']
])
const names = (label: Label) => [label.company, label.name].filter((s) => s !== label.ref && s.length >= 2)
const caption = (label: Label) => bookCaption(label.company + ' · ' + label.name)
const scopeChange =
  /(?:另[一外]|更?换|切换|改用|其他|别的)[^，。？！\n]{0,6}(?:账(?!款)|公司|企业|一本|一家|个账)|(?:另|换)(?:一)?[本家]/

// Recognize a bounded selector in a direct request, never infer a choice from mentioning a
// name in a narrative. Unclear wording is handled by the existing interactive ledger picker.
function namedChoice(text: string, labels: Label[]) {
  const mentions = (s: string) => labels.some((label) => names(label).some((name) => s.includes(name)))
  if (!mentions(text)) {
    const unbound = text.replace(/(?:本|我(?:们)?的?|当前|这[本家]?|该)(?:账簿|账套|公司|企业)/g, '')
    if (!text || scopeChange.test(text) || /[「『“"《]|账簿|账套|公司|企业/.test(unbound)) return 'choose'
    return
  }
  const start = text.replace(/^(?:请|麻烦)?(?:帮我)?(?:查询|查看|查|核对|分析|使用|选定|选择|看)(?:一下)?\s*/, '')
  const endQuote = quotes.get(start[0])
  const rest = endQuote ? start.slice(1) : start
  const candidates = labels.filter((label) =>
    [caption(label), ...names(label)].some((name) => {
      if (!rest.startsWith(name)) return false
      const trailing = rest.slice(name.length)
      if (endQuote && !trailing.startsWith(endQuote)) return false
      if (!endQuote && trailing && !/^(?:[，。！？：、,.:!?\s的]|\d{4}年)/.test(trailing)) return false
      const suffix = trailing.slice(endQuote?.length ?? 0).trim()
      return !suffix.startsWith('·') && !mentions(suffix) && !scopeChange.test(suffix)
    })
  )
  return candidates.length === 1 ? candidates[0].ref : 'choose'
}

export function exactBook(label: Label, book?: string) {
  return !!book && [label.ref, label.company, label.name, caption(label)].includes(bookCaption(book))
}

export function privateReadScope(
  state: unknown,
  labels: Label[],
  role: FinanceRole,
  tool: string,
  requested?: string
): 'missing' | 'choose' | 'conflict' | Partial<Scope> {
  const matches = labels.filter((label) => exactBook(label, requested))
  if (requested && /^[0-9a-f]{16}$/.test(requested) && !matches.length) return 'missing'
  const question = currentQuestion(state, role, tool)
  const explicit = question && namedChoice(question.text, labels)
  if (explicit === 'choose') return 'choose'
  const previous = question?.previous
  const chosen = explicit ?? previous?.book
  if (!chosen) return labels.length === 1 ? {} : 'choose'
  if (!labels.some((label) => label.ref === chosen)) return 'missing'
  if (requested && (matches.length !== 1 || matches[0].ref !== chosen)) return 'conflict'
  return previous?.book === chosen ? { book: chosen, period: previous.period } : { book: chosen }
}

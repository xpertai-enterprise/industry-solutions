import { AsyncLocalStorage } from 'node:async_hooks'
import type { BaseMessage } from '@langchain/core/messages'
import { z } from 'zod'

export type LedgerSelection = { book: string; period: string; revision: number }
type Selected = LedgerSelection | 'conflict' | undefined

// A selector only narrows an authenticated read. Quoting a selector is never a capability.
export const activeSelection = new AsyncLocalStorage<Selected>()
// A group frame or absent human input can only narrow the already authorized scope.
export const privateLedgerTurn = new AsyncLocalStorage<boolean>()
export function hasPrivateQuestion(messages: readonly BaseMessage[]) {
  const human = [...messages].reverse().find((m) => m.getType() === 'human')
  return !!human && !isGroupInput(human)
}

const addressed = z.object({ id: z.string(), text: z.string(), communication: z.object({}) })
const groupFrame = '\n\nAddressed input to handle now: '

function messageText(human: BaseMessage) {
  return typeof human.content === 'string'
    ? human.content
    : human.content.map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n')
}

export function isGroupInput(human: BaseMessage) {
  return messageText(human).includes(groupFrame)
}

export function selectionForTurn(messages: readonly BaseMessage[]): Selected {
  const human = [...messages].reverse().find((m) => m.getType() === 'human')
  if (!human) return
  const content = messageText(human)
  const i = content.lastIndexOf(groupFrame)
  if (i < 0) return selectionFromText(content)

  // groupModelInput ends in one JSON value. Newlines inside its message text are escaped.
  // A standalone selector after a pasted frame belongs to the outer, private message.
  const payload = content.slice(i + groupFrame.length)
  if (/\n> (?:finance )?book=/.test(payload)) return selectionFromText(content) ?? 'conflict'
  try {
    const parsed = addressed.safeParse(JSON.parse(payload))
    // Only the addressed message can select a ledger, never the public background.
    return parsed.success ? selectionFromText(parsed.data.text) : 'conflict'
  } catch {
    // An unreadable envelope must not silently widen a read to every authorized ledger.
    return 'conflict'
  }
}

function selectionFromText(text: string): Selected {
  let selection: LedgerSelection | undefined
  for (const line of text.split(/\r?\n/)) {
    // Accept the Finance workbench selector and the existing explicit ledgerQuote format.
    const match = /^> (finance )?book=([a-f0-9]{16}) period=(\d{4}-(?:0[1-9]|1[0-2])) revision=(\d{1,15})(.*)$/.exec(
      line
    )
    if (!match) {
      if (line.startsWith('> finance book=')) return 'conflict'
      continue
    }
    const [, auto, book, period, revision, extra] = match
    if (auto ? extra !== '' : !extra.startsWith(' op=')) return 'conflict'
    if (
      selection &&
      (selection.book !== book || selection.period !== period || selection.revision !== Number(revision))
    )
      return 'conflict'
    selection = { book, period, revision: Number(revision) }
  }
  return selection
}

/** Exercise persisted action offers and receipts without publishing a message or editing the ledger. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { localGroupSession } from './local-group-session.mjs'
import { offer } from '../dist/lib/platform/observation-actions.js'
import { PROVIDER, VIEW } from '../dist/lib/workbench.js'

let step = 'local group session'
try {
  const { groupId, get, execute } = await localGroupSession(process.argv.slice(2))
  step = 'published Finance observation in the selected group'
  const path = 'ai/groups/' + groupId
  const group = await get(path)
  const cards = group.messages.flatMap((m) =>
    (m.display ?? [])
      .filter((c) => c.type === 'resource_card' && c.data.actions?.some((a) => a.id === offer('refresh').id))
      .map((card) => ({ card, messageId: m.id }))
  )
  const { card, messageId } = cards.at(-1)
  assert.equal(card.data.resource.namespace, 'group-record')
  assert(!card.data.content && !card.data.open.selectionId)
  const request = (op, overrides = {}) => {
    const action = card.data.actions.find((a) => a.id === offer(op).id)
    assert(action && action.enabled !== false && action.execution === 'server')
    return {
      protocolVersion: 1,
      actionId: action.id,
      cardId: card.id,
      groupId,
      assistantId: group.xpertId,
      messageId,
      requestId: randomUUID(),
      idempotencyKey: randomUUID(),
      input: {},
      locale: 'en-US',
      ...overrides
    }
  }
  async function expectReceipt(body, expected) {
    const receipt = await execute(body)
    assert.equal(receipt.outcome, expected)
    assert.equal(receipt.actionId, body.actionId)
    assert.equal(receipt.idempotencyKey, body.idempotencyKey)
    return receipt
  }
  step = 'refresh, identity and deduplication'
  const r = request('refresh')
  const live = await expectReceipt(r, 'success')
  assert(Number.isSafeInteger(live.revision))
  assert.equal(live.data.open.viewKey, PROVIDER + '__' + VIEW)
  assert(live.data.open.selectionId)
  assert.deepEqual(await expectReceipt({ ...r, requestId: randomUUID() }, 'success'), live)
  step = 'message, identity and version checks'
  for (const key of ['messageId', 'cardId', 'assistantId'])
    await expectReceipt(request('refresh', { [key]: randomUUID() }), 'forbidden')
  await expectReceipt(request('refresh', { input: { selectionId: randomUUID() } }), 'invalid')
  await expectReceipt(request('quote', { expectedRevision: live.revision + 1 }), 'stale')
  step = 'quote and preview without sending'
  const quote = await expectReceipt(request('quote', { expectedRevision: live.revision }), 'success')
  assert(quote.data.text)
  const recipient = group.members.find((m) => m.kind === 'assistant' && m.active && m.subjectId !== group.xpertId)
  const preview = request('review', { expectedRevision: live.revision, input: { recipientId: recipient.id } })
  const out = await expectReceipt(preview, 'success')
  assert(out.data.ticket && out.data.text.includes(quote.data.text))
  assert.deepEqual(await expectReceipt({ ...preview, requestId: randomUUID() }, 'success'), out)
  assert.equal((await get(path)).messages.length, group.messages.length)
  console.log('Verified scoped refresh, replay, quote and review preview. No confirmation sent.')
} catch {
  console.error('ResourceCard verification failed at ' + step)
  process.exitCode = 1
}

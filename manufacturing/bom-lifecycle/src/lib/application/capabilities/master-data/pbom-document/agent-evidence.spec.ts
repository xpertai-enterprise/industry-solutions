jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (_ns: string, key: string) => key }))
import { randomUUID } from 'node:crypto'
import { evidenceRef, resolveAgentEvidence, deterministicRequestId, draftRef, parseDraftRef } from './agent-evidence'
import { nodes, features, prepare } from './agent-contracts'
import type { ImportSource } from './contracts'
const first: ImportSource = { id: randomUUID(), name: '汽车电驱.pdf', path: 'test.pdf', hash: 'abc', version: 1, total: 2, chunks: [{ id: 'c1', text: '功率 75 kW。等级 A。' }, { id: 'unread', text: '未读秘密参数' }], readChunks: ['c1'] }
describe('Agent import business contracts', () => {
  it('resolves exact unique quotes and requires a short reference for duplicates', () => {
    expect(resolveAgentEvidence({ quote: '功率 75 kW' }, [first]).chunkId).toBe('c1')
    const second = { ...first, id: randomUUID(), name: '补充.pdf' }
    expect(() => resolveAgentEvidence({ quote: '功率 75 kW' }, [first, second])).toThrow('多个片段')
    expect(resolveAgentEvidence({ quote: '功率 75 kW', ref: evidenceRef(second.id, 'c1') }, [first, second]).sourceId).toBe(second.id)
    expect(() => resolveAgentEvidence({ quote: '未读秘密参数' }, [first])).toThrow()
    expect(resolveAgentEvidence({ quote: '概括文字不是逐字抄写', ref: evidenceRef(first.id, 'c1') }, [first]).quote).toBe(first.chunks[0].text)
    expect(resolveAgentEvidence({ ref: evidenceRef(first.id, 'c1') }, [first]).quote).toBe(first.chunks[0].text)
    expect(() => resolveAgentEvidence({ ref: evidenceRef(first.id, 'unread') }, [first])).toThrow()
    expect(() => resolveAgentEvidence({ quote: '![Page 1](https://example.test/image.png)' }, [first])).toThrow('图片链接')
  })
  it('tolerates whitespace layout while retaining the exact source span and rejecting omitted words', () => {
    const source = { ...first, chunks: [{ id: 'c1', text: 'Root rated power: 75 kW.\n\nComponent grade A.' }] }
    expect(resolveAgentEvidence({ quote: 'power: 75 kW. Component grade A.' }, [source]).quote).toBe('power: 75 kW.\n\nComponent grade A.')
    expect(() => resolveAgentEvidence({ quote: 'power: 75 kW. grade A.' }, [source])).toThrow()
  })
  it('keeps identifiers deterministic and the concurrency token strict', () => {
    const id = deterministicRequestId({ conversation: 'one', key: 'motor' })
    expect(deterministicRequestId({ conversation: 'one', key: 'motor' })).toBe(id)
    expect(deterministicRequestId({ conversation: 'two', key: 'motor' })).not.toBe(id)
    expect(parseDraftRef(draftRef(id, 2))).toEqual({ draftId: id, expectedRevision: 2 })
    for (const ref of [id, `${id}@0`, `${id}@2@3`, `${id}@9007199254740993`]) expect(() => parseDraftRef(ref)).toThrow()
  })
  it('cannot assign component mapping or node identity to whole-product values', () => {
    const draft = draftRef(randomUUID(), 1), evidence = { quote: '功率 75 kW' }
    expect(nodes.safeParse({ draft, root: { nodeKey: 'R', quantity: 1, unit: 'SET', evidence, mapping: 'motor' } }).success).toBe(false)
    expect(features.safeParse({ draft, root: [{ nodeKey: 'R', key: 'power', value: 75, evidence }] }).success).toBe(false)
    expect(prepare.safeParse({ importId: randomUUID(), mode: 'delta', baseRootId: randomUUID(), sourceRevision: 'DOC-2', evidence }).success).toBe(true)
  })
})

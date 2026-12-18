jest.mock('../../bom-lifecycle-flow/src/bridge', () => ({
 objectValue: (v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? v : undefined,
 stringValue: (v: unknown) => typeof v === 'string' ? v : ''
}))
import { pbomToolEvent, rowIdentity } from './tool-events'
const event = (toolName: string, output: unknown, status = 'success') => ({ event: { id: 'event1', toolCallId: 'call1', toolName, data: { output, status } } } as any)
it('selects a draft and structure for node writes, features for feature writes', () => {
 expect(pbomToolEvent(event('pbom_library_write_import_nodes', JSON.stringify({draft:'draft1@3'})))).toMatchObject({selectionId:'draft:draft1',tab:'structure'})
 expect(pbomToolEvent(event('pbom_library_write_import_features', {content:JSON.stringify({draft:'draft1@4'})}))).toMatchObject({selectionId:'draft:draft1',tab:'features'})
})
it('selects enabled revision from finalization and extraction output', () => {
 for (const name of ['finalize_document_import','submit_extraction']) expect(pbomToolEvent(event(`pbom_library_${name}`,{resultRootId:'AUTO-ROOT',draft:'draft1@5'}))).toMatchObject({selectionId:'AUTO-ROOT',tab:'features'})
})
it('ignores failed/running/unrelated events and distinguishes component feature identities', () => {
 expect(pbomToolEvent(event('other_tool',{rootId:'x'}))).toBeUndefined()
 expect(pbomToolEvent(event('pbom_library_write_import_nodes',{draft:'x@2'},'running'))).toBeUndefined()
 expect(pbomToolEvent(event('pbom_library_write_import_nodes',{error:'failed'}))).toBeUndefined()
 expect(rowIdentity({nodeKey:'R/M1',featureKey:'grade'},'features')).not.toBe(rowIdentity({nodeKey:'R/M2',featureKey:'grade'},'features'))
})

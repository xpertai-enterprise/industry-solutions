jest.mock('../bom-lifecycle-flow/src/bridge', () => ({
  remoteBridge: { initialQuery: jest.fn(), invokeClientCommand: jest.fn() },
  objectValue: (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}))
jest.mock('./case-project-navigation', () => ({ assertNavigationSuccess: (response: { success: boolean }) => { if (!response.success) throw new Error('rejected') }, loadCaseProjectSelection: jest.fn(), openCaseProject: jest.fn() }))
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { loadCaseProjectSelection } from './case-project-navigation'
import { pipelineReturnParameters, returnToProjectPipeline } from './pipeline-return'
const id = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222'
const parameters = { pipelineCaseId: id, pipelineProjectId: other, pipelineInstanceId: id, pipelineRoundId: other, pipelineNodeId: id }
beforeEach(() => { jest.clearAllMocks(); jest.mocked(remoteBridge.initialQuery).mockReturnValue({ selectionId: id, parameters }); jest.mocked(remoteBridge.invokeClientCommand).mockResolvedValue({ success: true }) })
it('preserves the complete return focus without reopening the old canvas', async () => {
  await returnToProjectPipeline(id)
  expect(remoteBridge.invokeClientCommand).toHaveBeenCalledWith('workbench.navigation.open', { target: 'project.pipelines', projectId: other, pipelineInstanceId: id, pipelineRoundId: other, pipelineNodeId: id })
  expect(loadCaseProjectSelection).not.toHaveBeenCalled()
})
it('drops return focus after another Case was selected and rejects malformed identities', () => {
  expect(pipelineReturnParameters(other)).toEqual({})
  expect(pipelineReturnParameters(id, { parameters: { ...parameters, pipelineNodeId: '../other' } })).toEqual({})
})
it('does not report a rejected host navigation as success', async () => {
  jest.mocked(remoteBridge.invokeClientCommand).mockResolvedValue({ success: false })
  await expect(returnToProjectPipeline(id)).rejects.toThrow('rejected')
})

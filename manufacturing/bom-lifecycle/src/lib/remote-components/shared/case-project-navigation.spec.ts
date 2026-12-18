jest.mock('../bom-lifecycle-flow/src/bridge', () => ({ remoteBridge: { executeAction: jest.fn(), invokeClientCommand: jest.fn(), requestData: jest.fn() } }))
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { openCaseProject, projectCaseQuery } from './case-project-navigation'
import type { CaseProjectSelection } from '../../domain/case-project'

const selection: CaseProjectSelection = { projectId: '10000000-0000-4000-8000-000000000001', projectName: '汽车项目', status: 'ready', case: { id: '20000000-0000-4000-8000-000000000002', caseNo: 'AUTO-2', title: '汽车电机', viewKey: 'studio', flowTemplateKey: 'document_contract', flowTemplateVersion: 1 } }

beforeEach(() => jest.clearAllMocks())
it('replaces a stale URL Case and drops its product, node and tab', () => {
  expect(projectCaseQuery(selection, { selectionId: 'old-case', parameters: { productLineId: 'old-product', nodeKey: 'old-node', tab: 'features' } })).toEqual({ selectionId: selection.case!.id })
})
it('preserves a step within the same Case and clears Case state for an unlinked Project', () => {
  const query = { selectionId: selection.case!.id, parameters: { tab: 'features' } }
  expect(projectCaseQuery(selection, query)).toEqual(query)
  expect(projectCaseQuery({ ...selection, case: null, status: 'unlinked' }, query)).toEqual({})
  expect(projectCaseQuery({ ...selection, projectId: null, case: null, status: 'personal' }, query)).toEqual(query)
})
it('switches the chat workspace to the Case Project before locating the Case in the current View tab', async () => {
  const actions = jest.mocked(remoteBridge.executeAction), commands = jest.mocked(remoteBridge.invokeClientCommand)
  actions.mockResolvedValue({ success: true, data: { projectId: selection.projectId } })
  commands.mockResolvedValue({ success: true })
  await openCaseProject(selection.case!.id, 'studio', { tab: 'features' })
  expect(actions).toHaveBeenCalledWith('open_case_project', { caseId: selection.case!.id })
  expect(commands).toHaveBeenCalledTimes(2)
  expect(commands).toHaveBeenNthCalledWith(1, 'workbench.navigation.open', { target: 'assistant.project', projectId: selection.projectId })
  expect(commands).toHaveBeenNthCalledWith(2, 'workbench.navigation.open', { target: 'workbench.view', viewKey: 'studio', selectionId: selection.case!.id, parameters: { tab: 'features' } })
})
it('does not locate the Case after a newer selection supersedes the Project switch', async () => {
  let current = true
  jest.mocked(remoteBridge.executeAction).mockResolvedValue({ success: true, data: { projectId: selection.projectId } })
  jest.mocked(remoteBridge.invokeClientCommand).mockImplementationOnce(async () => {
    current = false
    return { success: true }
  })
  await openCaseProject(selection.case!.id, 'studio', {}, () => current)
  expect(remoteBridge.invokeClientCommand).toHaveBeenCalledTimes(1)
})
it('does not navigate on a failed binding and surfaces a navigation rejection', async () => {
  const actions = jest.mocked(remoteBridge.executeAction), commands = jest.mocked(remoteBridge.invokeClientCommand)
  actions.mockResolvedValue({ success: false, message: { zh_Hans: '项目关联失败' } })
  await expect(openCaseProject(selection.case!.id, 'studio')).rejects.toThrow('项目关联失败')
  expect(commands).not.toHaveBeenCalled()
  actions.mockResolvedValue({ success: true, data: { projectId: selection.projectId } })
  commands.mockResolvedValue({ success: false, message: 'Navigation cancelled' })
  await expect(openCaseProject(selection.case!.id, 'studio')).rejects.toThrow('Navigation cancelled')
  expect(commands).toHaveBeenCalledTimes(1)
})

it('ignores a completed binding when a newer Case selection has superseded it', async () => {
  let current = true
  jest.mocked(remoteBridge.executeAction).mockImplementationOnce(async () => {
    current = false
    return { success: true, data: { projectId: selection.projectId } }
  })
  await openCaseProject(selection.case!.id, 'studio', {}, () => current)
  expect(remoteBridge.invokeClientCommand).not.toHaveBeenCalled()
})

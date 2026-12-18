jest.mock('@xpert-ai/plugin-sdk', () => ({ RequestContext: {
  currentUserId: jest.fn(() => 'user-auto'), currentTenantId: jest.fn(() => 'tenant-auto'),
  getOrganizationId: jest.fn(() => 'org-auto'), hasPermission: jest.fn(() => false)
} }))
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { AIPermissionsEnum } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import { defineAgentTool } from './define-agent-tool'
import { masterDataToolFields } from './master-data-middleware.helpers'

beforeEach(() => { jest.clearAllMocks(); jest.mocked(RequestContext.hasPermission).mockReturnValue(false) })

it('rejects direct master-data tool calls even when the tool is attached to an engineer', async () => {
  const mutate = jest.fn(async () => ({ saved: true }))
  const tool = defineAgentTool(mutate, masterDataToolFields('super_bom_upsert_definition', 'Save the automotive model.', z.object({})))
  await expect(tool.invoke({})).rejects.toThrow('Evolution management permission')
  expect(mutate).not.toHaveBeenCalled()
  expect(RequestContext.hasPermission).toHaveBeenCalledWith(AIPermissionsEnum.EVOLUTION_MANAGE)
  jest.mocked(RequestContext.hasPermission).mockReturnValue(true)
  await expect(tool.invoke({})).resolves.toEqual({ saved: true })
  expect(mutate).toHaveBeenCalledTimes(1)
})

it('does not require master-data authority for ordinary engineering tools', async () => {
  const tool = defineAgentTool(async () => 'proposal saved', { name: 'put_requirement_gap', description: 'Submit an automotive feature proposal.',
    schema: z.object({}), verboseParsingErrors: true, metadata: { toolName: { en_US: 'Feature proposal', zh_Hans: '特征建议' } } })
  await expect(tool.invoke({})).resolves.toBe('proposal saved')
  expect(RequestContext.hasPermission).not.toHaveBeenCalled()
})

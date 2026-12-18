jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'model-runtime', pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { FeatureEvaluationModelService } from './feature-evaluation-model.service'

const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }
const copilotId = '25d2c170-4980-41b3-9022-0736c0d27e32'

class CopilotModelNotFoundException extends Error {}
const getDefaultChatModel = jest.fn()
const createScopedApi = jest.fn(() => ({ getDefaultChatModel }))
const plugin = { resolve: () => ({ createScopedApi }) }

function createService(query: jest.Mock, repository: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock }) {
  return new FeatureEvaluationModelService({ query, getRepository: () => repository } as unknown as DataSource, plugin as never)
}

describe('FeatureEvaluationModelService', () => {
  const repository = { findOne: jest.fn(), create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
  const query = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    getDefaultChatModel.mockRejectedValue(new CopilotModelNotFoundException('No default'))
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot ')) return [{ id: copilotId, name: 'Organization primary', role: 'primary', defaultModel: 'qwen3.6-plus' }]
      return [{ copilotId, model: 'qwen3.6-plus' }, { copilotId, model: 'qwen3.6-flash' }]
    })
  })

  it('lists organization copilots and the saved evaluation model', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: { copilotId, model: 'qwen3.6-flash' }, source: 'manual',
      copilots: [{ id: copilotId, name: 'Organization primary', role: 'primary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-flash', 'qwen3.6-plus'] }]
    })
  })

  it('rejects tenant copilots and persists an organization model', async () => {
    const service = createService(query, repository)
    await expect(service.save(scope, { copilotId: '630155dc-6c32-4dee-9f34-d3f14f22d2f3', model: 'qwen3.6-flash' }))
      .rejects.toMatchObject({ code: 'feature_evaluation_copilot_invalid' })
    repository.findOne.mockResolvedValue(null)
    await expect(service.save(scope, { copilotId, model: 'qwen3.6-flash' })).resolves.toEqual({ copilotId, model: 'qwen3.6-flash' })
    expect(repository.save).toHaveBeenCalledWith(expect.objectContaining({ copilotId, model: 'qwen3.6-flash', tenantId: scope.tenantId, organizationId: scope.organizationId }))
  })

  it('rejects a model that is not available for the selected Copilot', async () => {
    await expect(createService(query, repository).save(scope, { copilotId, model: 'qwen3.6-typo' }))
      .rejects.toMatchObject({ code: 'feature_evaluation_model_invalid' })
  })

  it('uses the host-resolved primary even when a different manual model was saved', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    getDefaultChatModel.mockResolvedValue({ copilotId, model: 'qwen3.6-plus' })
    await expect(createService(query, repository).resolve(scope)).resolves.toEqual({ copilotId, model: 'qwen3.6-plus' })
    expect(repository.save).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
    expect(createScopedApi).toHaveBeenCalledWith(scope)
  })

  it.each(['secondary', ''])('does not choose an arbitrary %s Copilot as the fallback', async role => {
    repository.findOne.mockResolvedValue(null)
    query.mockImplementation(async (sql: string) => sql.includes('FROM copilot ')
      ? [{ id: copilotId, name: 'Automotive evaluation', role, defaultModel: 'model-auto' }]
      : [{ copilotId, model: 'model-auto' }])
    await expect(createService(query, repository).resolve(scope)).resolves.toBeNull()
  })

  it('keeps an invalid explicit override visible as unavailable instead of silently switching models', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'unavailable-model' })
    await expect(createService(query, repository).resolve(scope)).resolves.toBeNull()
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('returns null when the saved Copilot is no longer enabled for the organization', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    query.mockImplementation(async (sql: string) => sql.includes('FROM copilot ') ? [] : [])
    await expect(createService(query, repository).resolve(scope)).resolves.toBeNull()
  })

  it('returns primary status without offering manual selectors and follows changes', async () => {
    const service = createService(query, repository)
    getDefaultChatModel.mockResolvedValue({ copilotId, model: 'new-primary' })
    await expect(service.inspect(scope)).resolves.toEqual({ current: { copilotId, model: 'new-primary' }, source: 'organization_primary', copilots: [] })
    getDefaultChatModel.mockResolvedValue({ copilotId, model: 'changed-primary' })
    await expect(service.resolve(scope)).resolves.toEqual({ copilotId, model: 'changed-primary' })
    await expect(service.save(scope, { copilotId, model: 'manual' })).resolves.toEqual({ copilotId, model: 'changed-primary' })
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('does not hide a host failure as missing configuration', async () => {
    getDefaultChatModel.mockRejectedValue(new Error('runtime unavailable'))
    await expect(createService(query, repository).inspect(scope)).rejects.toThrow('runtime unavailable')
    expect(query).not.toHaveBeenCalled()
  })

  it('requires an organization scope', async () => {
    await expect(createService(query, repository).inspect({ tenantId: 'tenant-auto' })).rejects.toBeInstanceOf(DomainRuleViolation)
    expect(query).not.toHaveBeenCalled()
  })
})

jest.mock('@xpert-ai/plugin-sdk', () => ({
  XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN: 'model-runtime',
  pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`
}))
import { ForbiddenException } from '@nestjs/common'
import { DataSource } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import { FeatureEvaluationModelService } from './feature-evaluation-model.service'

const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto', userId: 'user-auto' }
const copilotId = '25d2c170-4980-41b3-9022-0736c0d27e32'
const tenantCopilotId = '35d2c170-4980-41b3-9022-0736c0d27e33'
const providerId = '45d2c170-4980-41b3-9022-0736c0d27e34'

const pluginResolve = jest.fn(() => {
  throw new ForbiddenException('XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN is forbidden inside View call stacks')
})
const plugin = { resolve: pluginResolve }

function createService(query: jest.Mock, repository: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock }) {
  return new FeatureEvaluationModelService(
    { query, getRepository: () => repository } as unknown as DataSource,
    plugin as never
  )
}

describe('FeatureEvaluationModelService', () => {
  const repository = { findOne: jest.fn(), create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
  const query = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) return []
      if (sql.includes('AND c.role = \'primary\'')) return []
      if (sql.includes('FROM copilot c') && sql.includes('LEFT JOIN copilot_model default_model')) {
        return [{ id: copilotId, name: 'Organization primary', role: 'primary', defaultModel: 'qwen3.6-plus', providerId, providerOptions: null }]
      }
      if (sql.includes('FROM copilot_model m')) {
        return [{ copilotId, model: 'qwen3.6-plus' }, { copilotId, model: 'qwen3.6-flash' }]
      }
      if (sql.includes('FROM copilot_provider_model pm')) {
        return []
      }
      return []
    })
  })

  afterEach(() => {
    expect(pluginResolve).not.toHaveBeenCalled()
  })

  it('lists organization copilots and the saved evaluation model without calling plugin.resolve', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: { copilotId, model: 'qwen3.6-flash' },
      source: 'manual',
      copilots: [{ id: copilotId, name: 'Organization primary', role: 'primary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-flash', 'qwen3.6-plus'] }]
    })
  })

  it('merges copilot_model, copilot_provider_model and enabledModels while enforcing isProviderModelEnabled', async () => {
    repository.findOne.mockResolvedValue(null)
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) return []
      if (sql.includes('AND c.role = \'primary\'')) return []
      if (sql.includes('FROM copilot c') && sql.includes('LEFT JOIN copilot_model default_model')) {
        return [{
          id: copilotId,
          name: 'Org LLM',
          role: 'secondary',
          defaultModel: 'disabled-default',
          providerId,
          providerOptions: {
            enabledModels: [
              { model: 'qwen3.6-flash', modelType: 'llm' },
              { model: 'provider-custom', modelType: 'llm' },
              { model: 'embed-model', modelType: 'text-embedding' }
            ]
          }
        }]
      }
      if (sql.includes('FROM copilot_model m')) {
        return [{ copilotId, model: 'disabled-legacy' }, { copilotId, model: 'qwen3.6-flash' }]
      }
      if (sql.includes('FROM copilot_provider_model pm')) {
        return [{ providerId, model: 'provider-custom' }, { providerId, model: 'disabled-provider-model' }]
      }
      return []
    })

    const status = await createService(query, repository).inspect(scope)
    expect(status).toEqual({
      current: null,
      source: 'unconfigured',
      copilots: [{
        id: copilotId,
        name: 'Org LLM',
        role: 'secondary',
        defaultModel: 'disabled-default',
        models: ['provider-custom', 'qwen3.6-flash']
      }]
    })
  })

  it('resolves organization fixed primary binding from copilot_role_default and ignores manual overrides', async () => {
    let activeModel = 'new-primary'
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) {
        return [{
          scopeKey: scope.organizationId,
          mode: 'fixed',
          binding: { copilotId, model: activeModel, modelType: 'llm' }
        }]
      }
      if (sql.includes('INNER JOIN copilot_provider p') && sql.includes('WHERE c.id = $1::uuid')) {
        return [{ copilotId, providerId, providerValid: true, providerOptions: null }]
      }
      return []
    })

    const service = createService(query, repository)
    await expect(service.inspect(scope)).resolves.toEqual({
      current: { copilotId, model: 'new-primary' },
      source: 'organization_primary',
      copilots: []
    })
    activeModel = 'changed-primary'
    await expect(service.resolve(scope)).resolves.toEqual({ copilotId, model: 'changed-primary' })
    await expect(service.save(scope, { copilotId, model: 'manual' })).resolves.toEqual({ copilotId, model: 'changed-primary' })
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('inherits tenant fixed primary binding when organization mode is inherit', async () => {
    repository.findOne.mockResolvedValue(null)
    query.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM copilot_role_default')) {
        return [
          { scopeKey: scope.organizationId, mode: 'inherit', binding: null },
          { scopeKey: 'tenant', mode: 'fixed', binding: { copilotId: tenantCopilotId, model: 'tenant-llm', modelType: 'llm' } }
        ]
      }
      if (sql.includes('INNER JOIN copilot_provider p') && sql.includes('WHERE c.id = $1::uuid')) {
        expect(params).toEqual([tenantCopilotId, scope.tenantId, null])
        return [{ copilotId: tenantCopilotId, providerId, providerValid: true, providerOptions: null }]
      }
      return []
    })

    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: { copilotId: tenantCopilotId, model: 'tenant-llm' },
      source: 'organization_primary',
      copilots: []
    })
  })

  it('does not inherit tenant primary when organization explicitly disabled primary', async () => {
    repository.findOne.mockResolvedValue(null)
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) {
        return [
          { scopeKey: scope.organizationId, mode: 'disabled', binding: null },
          { scopeKey: 'tenant', mode: 'fixed', binding: { copilotId: tenantCopilotId, model: 'tenant-llm', modelType: 'llm' } }
        ]
      }
      if (sql.includes('FROM copilot c') && sql.includes('LEFT JOIN copilot_model default_model')) {
        return [{ id: copilotId, name: 'Org fallback', role: 'secondary', defaultModel: 'org-manual', providerId, providerOptions: null }]
      }
      if (sql.includes('FROM copilot_model m')) return [{ copilotId, model: 'org-manual' }]
      return []
    })

    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: null,
      source: 'unconfigured',
      copilots: [{ id: copilotId, name: 'Org fallback', role: 'secondary', defaultModel: 'org-manual', models: ['org-manual'] }]
    })
  })

  it('falls back to legacy copilot.role=primary when no copilot_role_default row exists', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) return []
      if (sql.includes('AND c.role = \'primary\'')) {
        return [{ copilotId, model: 'legacy-primary-model', providerId, providerValid: true, providerOptions: null }]
      }
      return []
    })

    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: { copilotId, model: 'legacy-primary-model' },
      source: 'organization_primary',
      copilots: []
    })
  })

  it('rejects primary bindings excluded by enabledModels or failing provider validity and falls back to manual selector', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) {
        return [{
          scopeKey: scope.organizationId,
          mode: 'fixed',
          binding: { copilotId, model: 'disabled-by-options', modelType: 'llm' }
        }]
      }
      if (sql.includes('INNER JOIN copilot_provider p') && sql.includes('WHERE c.id = $1::uuid')) {
        return [{
          copilotId,
          providerId,
          providerValid: true,
          providerOptions: { enabledModels: [{ model: 'qwen3.6-flash', modelType: 'llm' }] }
        }]
      }
      if (sql.includes('FROM copilot c') && sql.includes('LEFT JOIN copilot_model default_model')) {
        return [{
          id: copilotId,
          name: 'Org LLM',
          role: 'primary',
          defaultModel: 'qwen3.6-flash',
          providerId,
          providerOptions: { enabledModels: [{ model: 'qwen3.6-flash', modelType: 'llm' }] }
        }]
      }
      if (sql.includes('FROM copilot_model m')) return [{ copilotId, model: 'qwen3.6-flash' }]
      return []
    })

    await expect(createService(query, repository).inspect(scope)).resolves.toEqual({
      current: { copilotId, model: 'qwen3.6-flash' },
      source: 'manual',
      copilots: [{ id: copilotId, name: 'Org LLM', role: 'primary', defaultModel: 'qwen3.6-flash', models: ['qwen3.6-flash'] }]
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

  it('keeps an invalid explicit override visible as unavailable instead of silently switching models', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'unavailable-model' })
    await expect(createService(query, repository).resolve(scope)).resolves.toBeNull()
    expect(repository.save).not.toHaveBeenCalled()
  })

  it('returns null when the saved Copilot is no longer enabled for the organization', async () => {
    repository.findOne.mockResolvedValue({ copilotId, model: 'qwen3.6-flash' })
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM copilot_role_default')) return []
      return []
    })
    await expect(createService(query, repository).resolve(scope)).resolves.toBeNull()
  })

  it('propagates database errors instead of hiding them as missing configuration', async () => {
    query.mockRejectedValueOnce(new Error('database unavailable'))
    await expect(createService(query, repository).inspect(scope)).rejects.toThrow('database unavailable')
  })

  it('requires an organization scope', async () => {
    await expect(createService(query, repository).inspect({ tenantId: 'tenant-auto' })).rejects.toBeInstanceOf(DomainRuleViolation)
    expect(query).not.toHaveBeenCalled()
  })
})

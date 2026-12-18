import { Inject, Injectable } from '@nestjs/common'
import { XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN, type AgentMiddlewareRuntimeServiceApi, type PluginContext } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from '../../tokens'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { DomainRuleViolation } from '../../domain/errors'
import type { LifecycleScope } from '../../domain/types'
import { FeatureEvaluationModelEntity } from '../../infrastructure/entities/feature-evaluation-model.entity'
import { scopedColumns, scopedWhere } from '../../application/core/scope'

export interface FeatureEvaluationModelRef {
  copilotId: string
  model: string
}

export interface FeatureEvaluationCopilotOption {
  id: string
  name: string
  role: string
  defaultModel: string
  models: string[]
}

export interface FeatureEvaluationModelStatus {
  current: FeatureEvaluationModelRef | null
  source: 'organization_primary' | 'manual' | 'unconfigured'
  copilots: FeatureEvaluationCopilotOption[]
}

interface CopilotRow {
  id: string
  name: string
  role: string
  defaultModel: string | null
}

interface CopilotModelRow {
  copilotId: string
  model: string
}

@Injectable()
export class FeatureEvaluationModelService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource,
    @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) private readonly plugin: PluginContext) {}

  async inspect(scope: LifecycleScope): Promise<FeatureEvaluationModelStatus> {
    this.requireOrganization(scope)
    const primary = await this.organizationPrimary(scope)
    if (primary) return { current: primary, source: 'organization_primary', copilots: [] }
    const copilots = await this.listOrganizationCopilots(scope)
    const current = await this.resolveFromCopilots(scope, copilots)
    return { current, source: current ? 'manual' : 'unconfigured', copilots }
  }

  async resolve(scope: LifecycleScope): Promise<FeatureEvaluationModelRef | null> {
    this.requireOrganization(scope)
    return await this.organizationPrimary(scope) ?? this.resolveFromCopilots(scope, await this.listOrganizationCopilots(scope))
  }

  private async organizationPrimary(scope: LifecycleScope): Promise<FeatureEvaluationModelRef | null> {
    const runtime = this.plugin.resolve<AgentMiddlewareRuntimeServiceApi>(XPERT_AGENT_MIDDLEWARE_RUNTIME_TOKEN)
      .createScopedApi({ tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId })
    if (!runtime.getDefaultChatModel) throw new Error('The host does not support default model resolution')
    try {
      const model = await runtime.getDefaultChatModel()
      return model?.copilotId && model.model ? { copilotId: model.copilotId, model: model.model } : null
    } catch (error) {
      if (error instanceof Error && error.constructor.name === 'CopilotModelNotFoundException') return null
      throw error
    }
  }

  private async resolveFromCopilots(scope: LifecycleScope, copilots: FeatureEvaluationCopilotOption[]): Promise<FeatureEvaluationModelRef | null> {
    const row = await this.dataSource.getRepository(FeatureEvaluationModelEntity).findOne({ where: scopedWhere<FeatureEvaluationModelEntity>(scope, {}) })
    if (!row) return null
    const copilot = copilots.find((item) => item.id === row.copilotId)
    const model = row.model.trim()
    if (!copilot || !copilot.models.includes(model)) return null
    return { copilotId: row.copilotId, model }
  }

  async save(scope: LifecycleScope, input: FeatureEvaluationModelRef): Promise<FeatureEvaluationModelRef> {
    this.requireOrganization(scope)
    const primary = await this.organizationPrimary(scope)
    if (primary) return primary
    const copilots = await this.listOrganizationCopilots(scope)
    const copilot = copilots.find((item) => item.id === input.copilotId)
    if (!copilot) throw new DomainRuleViolation('feature_evaluation_copilot_invalid', 'Select an enabled Copilot that belongs to the current organization')
    const model = input.model.trim()
    if (!model) throw new DomainRuleViolation('feature_evaluation_model_invalid', 'Enter a model name for the selected organization Copilot')
    if (!copilot.models.includes(model)) throw new DomainRuleViolation('feature_evaluation_model_invalid', 'Select a model that is available for the selected organization Copilot')
    const repository = this.dataSource.getRepository(FeatureEvaluationModelEntity)
    const existing = await repository.findOne({ where: scopedWhere<FeatureEvaluationModelEntity>(scope, {}) })
    const saved = await repository.save(existing
      ? Object.assign(existing, { copilotId: copilot.id, model, createdById: scope.userId })
      : repository.create({ ...scopedColumns(scope), copilotId: copilot.id, model }))
    return { copilotId: saved.copilotId, model: saved.model }
  }

  private async listOrganizationCopilots(scope: LifecycleScope): Promise<FeatureEvaluationCopilotOption[]> {
    const copilots = await this.dataSource.query<CopilotRow[]>(
      `SELECT c.id, COALESCE(NULLIF(BTRIM(c.name), ''), c.role, c.id::text) AS name, COALESCE(c.role, '') AS role, default_model.model AS "defaultModel"
       FROM copilot c LEFT JOIN copilot_model default_model ON default_model.id = c."copilotModelId"
       WHERE c."tenantId" = $1 AND c.enabled = true AND c."organizationId" = $2 AND COALESCE(c.role, '') <> 'embedding'
       ORDER BY c.role, name`,
      [scope.tenantId, scope.organizationId]
    )
    if (!copilots.length) return []
    const models = await this.dataSource.query<CopilotModelRow[]>(
      `SELECT m."copilotId" AS "copilotId", m.model FROM copilot_model m
       WHERE m."copilotId" = ANY($1::uuid[]) AND m.model IS NOT NULL AND BTRIM(m.model) <> ''
         AND (m."modelType" IS NULL OR m."modelType" = 'llm')`,
      [copilots.map((item) => item.id)]
    )
    const modelsByCopilot = new Map<string, string[]>()
    for (const row of models) {
      const model = row.model.trim()
      const list = modelsByCopilot.get(row.copilotId) ?? []
      if (!list.includes(model)) list.push(model)
      modelsByCopilot.set(row.copilotId, list)
    }
    return copilots.map((item) => {
      const defaultModel = item.defaultModel?.trim() ?? ''
      const names = [...(modelsByCopilot.get(item.id) ?? [])]
      if (defaultModel && !names.includes(defaultModel)) names.push(defaultModel)
      names.sort((left, right) => left.localeCompare(right))
      return { id: item.id, name: item.name, role: item.role, defaultModel, models: names }
    })
  }

  private requireOrganization(scope: LifecycleScope) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId) {
      throw new DomainRuleViolation('organization_required', 'Open Application Management in an organization with a signed-in user')
    }
  }
}

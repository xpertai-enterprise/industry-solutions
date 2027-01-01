import { Inject, Injectable, Optional } from '@nestjs/common'
import { AiModelTypeEnum, isProviderModelEnabled, type ICopilotProvider } from '@xpert-ai/contracts'
import type { PluginContext } from '@xpert-ai/plugin-sdk'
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

interface RoleDefaultRow {
  scopeKey: string
  mode: string
  binding: unknown
}

interface ValidatedPrimaryRow {
  copilotId: string
  providerId: string | null
  providerValid: boolean | null
  providerOptions: unknown
}

interface LegacyPrimaryRow {
  copilotId: string
  model: string
  providerId: string | null
  providerValid: boolean | null
  providerOptions: unknown
}

interface CopilotRow {
  id: string
  name: string
  role: string
  defaultModel: string | null
  providerId?: string | null
  providerOptions?: unknown
}

interface CopilotModelRow {
  copilotId: string
  model: string
}

interface CopilotProviderModelRow {
  providerId: string
  model: string
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

@Injectable()
export class FeatureEvaluationModelService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(BOM_LIFECYCLE_PLUGIN_CONTEXT) _plugin?: PluginContext
  ) {}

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
    const tenantId = scope.tenantId!
    const organizationId = scope.organizationId!
    const rows = await this.dataSource.query<RoleDefaultRow[]>(
      `SELECT "scopeKey", mode, binding
       FROM copilot_role_default
       WHERE "tenantId" = $1 AND "scopeKey" = ANY($2::text[]) AND role = 'primary'`,
      [tenantId, [organizationId, 'tenant']]
    )
    const own = rows.find((row) => row.scopeKey === organizationId)
    const tenant = rows.find((row) => row.scopeKey === 'tenant')

    if (own && own.mode !== 'inherit') {
      if (own.mode !== 'fixed') return null
      return this.validatePrimaryBinding(tenantId, organizationId, own.binding)
    }
    if (!own) {
      const legacyOrg = await this.queryLegacyPrimary(tenantId, organizationId)
      if (legacyOrg) return legacyOrg
    }
    if (tenant) {
      if (tenant.mode !== 'fixed') return null
      return this.validatePrimaryBinding(tenantId, null, tenant.binding)
    }
    return this.queryLegacyPrimary(tenantId, null)
  }

  private async validatePrimaryBinding(
    tenantId: string,
    organizationId: string | null,
    rawBinding: unknown
  ): Promise<FeatureEvaluationModelRef | null> {
    const binding = parsePrimaryBinding(rawBinding)
    if (!binding) return null
    const rows = await this.dataSource.query<ValidatedPrimaryRow[]>(
      `SELECT c.id AS "copilotId", p.id AS "providerId", p."isValid" AS "providerValid", p.options AS "providerOptions"
       FROM copilot c
       INNER JOIN copilot_provider p ON p."copilotId" = c.id
       WHERE c.id = $1::uuid AND c."tenantId" = $2
         AND ($3::uuid IS NULL AND c."organizationId" IS NULL OR $3::uuid IS NOT NULL AND (c."organizationId" = $3::uuid OR c."organizationId" IS NULL))
         AND c.enabled = true AND c."deletedAt" IS NULL
         AND COALESCE(c.visibility, '') <> 'private'
         AND COALESCE(p."isValid", true) <> false
       LIMIT 1`,
      [binding.copilotId, tenantId, organizationId]
    )
    const row = rows[0]
    if (!row) return null
    const options = parseJsonObject(row.providerOptions) as ICopilotProvider['options']
    return isProviderModelEnabled({ options }, { model: binding.model, modelType: AiModelTypeEnum.LLM })
      ? binding
      : null
  }

  private async queryLegacyPrimary(
    tenantId: string,
    organizationId: string | null
  ): Promise<FeatureEvaluationModelRef | null> {
    const rows = await this.dataSource.query<LegacyPrimaryRow[]>(
      `SELECT c.id AS "copilotId", m.model AS model, p.id AS "providerId", p."isValid" AS "providerValid", p.options AS "providerOptions"
       FROM copilot c
       INNER JOIN copilot_model m ON m.id = c."copilotModelId"
       INNER JOIN copilot_provider p ON p."copilotId" = c.id
       WHERE c."tenantId" = $1
         AND ($2::uuid IS NULL AND c."organizationId" IS NULL OR $2::uuid IS NOT NULL AND c."organizationId" = $2::uuid)
         AND c.enabled = true AND c."deletedAt" IS NULL
         AND COALESCE(c.visibility, '') <> 'private'
         AND COALESCE(p."isValid", true) <> false
         AND c.role = 'primary'
         AND m.model IS NOT NULL AND BTRIM(m.model) <> ''
         AND (m."modelType" IS NULL OR m."modelType" = 'llm')
       ORDER BY c."createdAt" ASC, c.id ASC
       LIMIT 1`,
      [tenantId, organizationId]
    )
    const row = rows[0]
    const model = row?.model?.trim()
    if (!row || !model) return null
    const options = parseJsonObject(row.providerOptions) as ICopilotProvider['options']
    return isProviderModelEnabled({ options }, { model, modelType: AiModelTypeEnum.LLM })
      ? { copilotId: row.copilotId, model }
      : null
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
      `SELECT c.id,
              COALESCE(NULLIF(BTRIM(c.name), ''), c.role, c.id::text) AS name,
              COALESCE(c.role, '') AS role,
              default_model.model AS "defaultModel",
              p.id AS "providerId",
              p.options AS "providerOptions"
       FROM copilot c
       LEFT JOIN copilot_model default_model ON default_model.id = c."copilotModelId"
       LEFT JOIN copilot_provider p ON p."copilotId" = c.id
       WHERE c."tenantId" = $1
         AND c.enabled = true
         AND c."deletedAt" IS NULL
         AND c."organizationId" = $2
         AND COALESCE(c.visibility, '') <> 'private'
         AND COALESCE(c.role, '') <> 'embedding'
         AND COALESCE(p."isValid", true) <> false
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
    const providerIds = copilots
      .map((item) => item.providerId)
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    const providerModels = providerIds.length
      ? await this.dataSource.query<CopilotProviderModelRow[]>(
          `SELECT pm."providerId" AS "providerId", pm."modelName" AS model
           FROM copilot_provider_model pm
           WHERE pm."providerId" = ANY($1::uuid[])
             AND COALESCE(pm."isValid", true) <> false
             AND pm."modelName" IS NOT NULL AND BTRIM(pm."modelName") <> ''
             AND (pm."modelType" IS NULL OR pm."modelType" = 'llm')`,
          [providerIds]
        )
      : []
    const modelsByCopilot = new Map<string, string[]>()
    for (const row of models) {
      const model = row.model.trim()
      const list = modelsByCopilot.get(row.copilotId) ?? []
      if (!list.includes(model)) list.push(model)
      modelsByCopilot.set(row.copilotId, list)
    }
    const modelsByProvider = new Map<string, string[]>()
    for (const row of providerModels) {
      const model = row.model.trim()
      const list = modelsByProvider.get(row.providerId) ?? []
      if (!list.includes(model)) list.push(model)
      modelsByProvider.set(row.providerId, list)
    }
    return copilots.map((item) => {
      const options = parseJsonObject(item.providerOptions) as ICopilotProvider['options']
      const defaultModel = item.defaultModel?.trim() ?? ''
      const candidates = new Set<string>(modelsByCopilot.get(item.id) ?? [])
      if (item.providerId) {
        for (const model of modelsByProvider.get(item.providerId) ?? []) candidates.add(model)
      }
      if (defaultModel) candidates.add(defaultModel)
      const enabledModels = options?.enabledModels
      if (Array.isArray(enabledModels)) {
        for (const entry of enabledModels) {
          if (
            entry &&
            entry.modelType === AiModelTypeEnum.LLM &&
            typeof entry.model === 'string' &&
            entry.model.trim()
          ) {
            candidates.add(entry.model.trim())
          }
        }
      }
      const names = [...candidates]
        .filter((name) => isProviderModelEnabled({ options }, { model: name, modelType: AiModelTypeEnum.LLM }))
        .sort((left, right) => left.localeCompare(right))
      return { id: item.id, name: item.name, role: item.role, defaultModel, models: names }
    })
  }

  private requireOrganization(scope: LifecycleScope) {
    if (!scope.tenantId || !scope.organizationId || !scope.userId) {
      throw new DomainRuleViolation('organization_required', 'Open Application Management in an organization with a signed-in user')
    }
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : undefined
    } catch {
      return undefined
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function parsePrimaryBinding(raw: unknown): FeatureEvaluationModelRef | null {
  const obj = parseJsonObject(raw)
  if (!obj) return null
  const copilotId = typeof obj['copilotId'] === 'string' ? obj['copilotId'].trim() : ''
  const model = typeof obj['model'] === 'string' ? obj['model'].trim() : ''
  const modelType = obj['modelType']
  if (!UUID_REGEX.test(copilotId) || !model) return null
  if (modelType !== undefined && modelType !== null && modelType !== AiModelTypeEnum.LLM) return null
  return { copilotId, model }
}

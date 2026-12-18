import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { IPluginConfigResolver } from '@xpert-ai/plugin-sdk'
import { IsNull, Repository } from 'typeorm'
import {
  DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML,
  BomDocumentIntakePluginConfig,
  parseBomDocumentIntakeConfigYaml,
  resolveBomDocumentIntakePluginConfig,
  stringifyBomDocumentIntakeMatchingConfig
} from './bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_MATCHING_CONFIG_KEY, BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from './constants'
import { BomDocumentIntakeConfig } from './entities'
import { BomDocumentScope } from './types'

const PLUGIN_CONFIG_RESOLVER_TOKEN = 'XPERT_PLUGIN_CONFIG_RESOLVER'

@Injectable()
export class BomDocumentIntakeConfigService {
  constructor(
    @InjectRepository(BomDocumentIntakeConfig)
    private readonly configRepository: Repository<BomDocumentIntakeConfig>,
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  async getMatchingConfigView(scope: BomDocumentScope) {
    const stored = await this.findStoredConfig(scope)
    const basePluginConfig = this.resolvePluginConfig(scope)
    const overrideConfig = stored?.parsedConfig
    const effectivePluginConfig = mergePluginConfig(basePluginConfig, overrideConfig)
    const resolved = resolveBomDocumentIntakePluginConfig(effectivePluginConfig)

    return {
      yaml: stored?.yaml ?? stringifyBomDocumentIntakeMatchingConfig(basePluginConfig.matching),
      defaultYaml: DEFAULT_BOM_DOCUMENT_INTAKE_MATCHING_YAML,
      source: stored ? 'workspace' : basePluginConfig.matching ? 'plugin' : 'default',
      updatedAt: stored?.updatedAt?.toISOString(),
      updatedById: stored?.updatedById,
      parsedConfig: effectivePluginConfig,
      resolvedConfig: resolved
    }
  }

  async saveMatchingConfigYaml(scope: BomDocumentScope, yaml: string) {
    const parsedConfig = parseBomDocumentIntakeConfigYaml(yaml)
    const existing = await this.findStoredConfig(scope)
    const entity = existing ?? this.configRepository.create(this.scopeEntity(scope))
    entity.configKey = BOM_DOCUMENT_INTAKE_MATCHING_CONFIG_KEY
    entity.yaml = yaml
    entity.parsedConfig = parsedConfig
    entity.updatedById = scope.userId ?? undefined
    const saved = await this.configRepository.save(entity)
    const effectivePluginConfig = mergePluginConfig(this.resolvePluginConfig(scope), saved.parsedConfig)

    return {
      yaml: saved.yaml,
      source: 'workspace',
      updatedAt: saved.updatedAt?.toISOString(),
      updatedById: saved.updatedById,
      parsedConfig: effectivePluginConfig,
      resolvedConfig: resolveBomDocumentIntakePluginConfig(effectivePluginConfig)
    }
  }

  async resetMatchingConfig(scope: BomDocumentScope) {
    const existing = await this.findStoredConfig(scope)
    if (existing?.id) {
      await this.configRepository.delete(existing.id)
    }
    return this.getMatchingConfigView(scope)
  }

  async getPluginConfigOverride(scope: BomDocumentScope): Promise<BomDocumentIntakePluginConfig | undefined> {
    const stored = await this.findStoredConfig(scope)
    return stored?.parsedConfig
  }

  private resolvePluginConfig(scope: BomDocumentScope): BomDocumentIntakePluginConfig {
    return (
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(BOM_DOCUMENT_INTAKE_PLUGIN_NAME, {
        organizationId: scope.organizationId ?? undefined,
        defaults: {}
      }) ?? {}
    )
  }

  private async findStoredConfig(scope: BomDocumentScope) {
    return this.configRepository.findOne({
      where: {
        ...this.scopeWhere(scope),
        configKey: BOM_DOCUMENT_INTAKE_MATCHING_CONFIG_KEY
      }
    })
  }

  private scopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? IsNull()
    }
  }

  private scopeEntity(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      configKey: BOM_DOCUMENT_INTAKE_MATCHING_CONFIG_KEY
    }
  }
}

function mergePluginConfig(
  baseConfig: BomDocumentIntakePluginConfig,
  overrideConfig: BomDocumentIntakePluginConfig | undefined
): BomDocumentIntakePluginConfig {
  if (!overrideConfig) {
    return baseConfig
  }
  return {
    ...baseConfig,
    ...overrideConfig,
    matching: overrideConfig.matching ?? baseConfig.matching,
    materialMatching: overrideConfig.materialMatching ?? baseConfig.materialMatching,
    drawingCharacteristics: overrideConfig.drawingCharacteristics ?? baseConfig.drawingCharacteristics,
    materialOntology: overrideConfig.materialOntology ?? baseConfig.materialOntology
  }
}

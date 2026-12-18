import { Inject, Injectable, Optional } from '@nestjs/common'
import type { IPluginConfigResolver } from '@xpert-ai/plugin-sdk'
import {
  DEFAULT_BOM_MATERIAL_ONTOLOGY_CONFIG,
  type BomDocumentIntakePluginConfig,
  type BomMaterialOntologyRuntimeConfig
} from '../../bom-document-intake.config'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../../constants'
import type { MaterialScope } from '../contracts'

const PLUGIN_CONFIG_RESOLVER_TOKEN = 'XPERT_PLUGIN_CONFIG_RESOLVER'

@Injectable()
export class MaterialOntologyConfigService {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver
  ) {}

  get(scope: MaterialScope): BomMaterialOntologyRuntimeConfig {
    const pluginConfig = this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(
      BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
      { organizationId: scope.organizationId, defaults: {} }
    )
    const configured = pluginConfig?.materialOntology
    return {
      ...DEFAULT_BOM_MATERIAL_ONTOLOGY_CONFIG,
      ...configured,
      knowledgebaseId: configured?.knowledgebaseId?.trim() || undefined
    }
  }
}


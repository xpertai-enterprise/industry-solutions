import { documentBomBlueprint, documentStudioKinds } from '../../document-bom/blueprints'
import type { DocumentBomKind, StudioText } from '../../document-bom/contracts'
import type { FlowTemplateOption } from '../shared/case-selector-model'

/** Group the shared contract/order workbench without changing saved Case identities. */
export function documentCaseSelectorTemplate(kind: DocumentBomKind, localize: (text: StudioText) => string): FlowTemplateOption {
  const definition = documentBomBlueprint(kind === 'technical_notice' ? kind : 'contract')
  return {
    key: definition.templateKey,
    version: definition.version,
    title: localize(definition.title),
    includedTemplateKeys: documentStudioKinds(kind).map(item => documentBomBlueprint(item).templateKey)
  }
}

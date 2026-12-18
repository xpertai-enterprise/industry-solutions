import {
  BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
} from './quick-quotation-ontology.manifest';
import type {
  BomOntologyEntityInput,
  BomOntologyEntityTypeDefinition,
  BomOntologyRelationInput,
  BomOntologyRelationTypeDefinition,
} from './quick-quotation-ontology.types';

export interface BomOntologyDefinitionDraft {
  entityTypes: BomOntologyEntityTypeDefinition[];
  relationTypes: BomOntologyRelationTypeDefinition[];
  actionTypes: [];
  dataBindings: [];
  instances: BomOntologyEntityInput[];
  relations: BomOntologyRelationInput[];
  layout: {
    entityTypePositions: Record<string, { x: number; y: number }>;
    instancePositions: Record<string, { x: number; y: number }>;
    viewport: { x: number; y: number; zoom: number };
  };
}

export function buildQuickQuotationOntologyDefinitionDraft(): BomOntologyDefinitionDraft {
  return {
    entityTypes: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes.map(
      (entityType) => ({
        ...entityType,
        attributes: entityType.attributes.map((attribute) => ({ ...attribute })),
      }),
    ),
    relationTypes: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.relationTypes.map(
      (relationType) => ({
        ...relationType,
        attributes: relationType.attributes.map((attribute) => ({
          ...attribute,
        })),
      }),
    ),
    actionTypes: [],
    dataBindings: [],
    instances: [],
    relations: [],
    layout: {
      entityTypePositions: Object.fromEntries(
        BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes.map(
          (entityType, index) => [
            entityType.code,
            {
              x: 160 + (index % 4) * 280,
              y: 120 + Math.floor(index / 4) * 220,
            },
          ],
        ),
      ),
      instancePositions: {},
      viewport: { x: 0, y: 0, zoom: 0.85 },
    },
  };
}

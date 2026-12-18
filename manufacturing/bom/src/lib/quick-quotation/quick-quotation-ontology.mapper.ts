import type {
  ConfigurationFactDto,
  QuickCostingLineDto,
  QuickCostingRevisionDto,
  QuickQuotationFactValue,
  QuickQuotationProjectDetailDto,
  QuickQuotationRevisionDto,
  QuickQuotationSourceDocumentDto,
  TechnicalBomComponentContextSnapshotV1,
  TechnicalBomLineDto,
} from './quick-quotation.types';
import type { PricingStatus } from '../material-ontology/contracts';
import {
  BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
  BOM_QUICK_QUOTATION_DATASET_RESOURCE_ID,
  BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID,
  BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
  BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
} from './quick-quotation-ontology.manifest';
import type {
  BomOntologyEntityInput,
  BomOntologyJsonObject,
  BomOntologyJsonValue,
  BomOntologyPublishRequest,
  BomOntologyRelationInput,
} from './quick-quotation-ontology.types';

export interface QuickQuotationOntologySnapshot {
  project: QuickQuotationProjectDetailDto;
  costing?: QuickCostingRevisionDto;
  quotation?: QuickQuotationRevisionDto;
}

export function defaultQuickQuotationOntologyResourceId(
  _projectNo: string,
): string {
  return BOM_QUICK_QUOTATION_DATASET_RESOURCE_ID;
}

export function mapQuickQuotationOntology(
  snapshot: QuickQuotationOntologySnapshot,
): BomOntologyPublishRequest {
  const { project, costing, quotation } = snapshot;
  const entities = new Map<string, BomOntologyEntityInput>();
  const relations = new Map<string, BomOntologyRelationInput>();
  const sourcesById = new Map(
    project.sources.map((source) => [source.id, source]),
  );
  const factsByKey = new Map<string, ConfigurationFactDto[]>();

  for (const fact of project.facts) {
    factsByKey.set(fact.key, [...(factsByKey.get(fact.key) ?? []), fact]);
  }

  const addEntity = (
    entityTypeCode: string,
    externalKey: string,
    displayName: string,
    attributes: Record<string, unknown>,
    provenanceRef: string,
    evidence?: Record<string, unknown>,
    options?: { compact?: boolean },
  ) => {
    const key = entityKey(entityTypeCode, externalKey);
    if (entities.has(key)) return;
    const compact = options?.compact ?? false;
    entities.set(key, {
      entityTypeCode,
      externalKey,
      displayName,
      ...(!compact ? { currentStateCode: 'active' } : {}),
      attributes: jsonObject(attributes),
      ...(evidence ? { evidence: jsonObject(evidence) } : {}),
      ...(!compact
        ? {
            provenance: [
              {
                source: 'resource_instance' as const,
                ref: provenanceRef,
              },
            ],
          }
        : {}),
    });
  };

  const addRelation = (
    relationTypeCode: string,
    sourceEntityTypeCode: string,
    sourceExternalKey: string,
    targetEntityTypeCode: string,
    targetExternalKey: string,
    attributes: Record<string, unknown> = {},
    provenanceRef?: string,
  ) => {
    const sourceKey = entityKey(sourceEntityTypeCode, sourceExternalKey);
    const targetKey = entityKey(targetEntityTypeCode, targetExternalKey);
    if (!entities.has(sourceKey) || !entities.has(targetKey)) return;
    const key = `${relationTypeCode}:${sourceKey}:${targetKey}`;
    if (relations.has(key)) return;
    const relationAttributes = jsonObject(attributes);
    relations.set(key, {
      relationTypeCode,
      source: {
        entityTypeCode: sourceEntityTypeCode,
        externalKey: sourceExternalKey,
      },
      target: {
        entityTypeCode: targetEntityTypeCode,
        externalKey: targetExternalKey,
      },
      ...(Object.keys(relationAttributes).length
        ? { attributes: relationAttributes }
        : {}),
      ...(provenanceRef
        ? {
            provenance: [
              {
                source: 'derived',
                ref: provenanceRef,
              },
            ],
          }
        : {}),
    });
  };

  addEntity(
    'quotation_project',
    project.id,
    `${project.projectNo} · ${project.name}`,
    {
      project_no: project.projectNo,
      name: project.name,
      customer_name: project.customerName,
      quantity: project.quantity,
      status: project.status,
      revision: project.revision,
    },
    `bom.quick_quotation_project:${project.id}`,
  );

  const superBomVersionKey = project.version?.id ?? project.superBomVersionId;
  addEntity(
    'super_bom_version',
    superBomVersionKey,
    project.version
      ? `${project.family?.name ?? project.family?.code ?? 'Super BOM'} v${project.version.version}`
      : `Super BOM ${superBomVersionKey}`,
    {
      family_code: project.family?.code,
      family_name: project.family?.name,
      version: project.version?.version ?? superBomVersionKey,
      status: project.version?.status ?? 'pinned',
      revision: project.version?.revision,
    },
    `bom.quick_quote_super_bom_version:${superBomVersionKey}`,
  );
  addRelation(
    'project_uses_super_bom',
    'quotation_project',
    project.id,
    'super_bom_version',
    superBomVersionKey,
  );

  for (const source of project.sources) {
    addSourceDocument(addEntity, project, source);
    addRelation(
      'project_has_source_document',
      'quotation_project',
      project.id,
      'source_document',
      source.id,
    );
  }

  for (const fact of project.facts) {
    addEntity(
      'product_feature',
      fact.id,
      `${fact.key} · ${displayFactValue(fact.value)}`,
      {
        feature_key: fact.key,
        feature_value: fact.value,
        normalized_value: displayFactValue(fact.value),
        source_type: fact.sourceType,
        status: fact.status,
        confidence: fact.confidence,
        revision: fact.revision,
      },
      `bom.quick_quotation_configuration_fact:${fact.id}`,
      {
        sourceDocumentId: fact.evidence?.documentId,
        extractionRunId: fact.evidence?.runId,
        characteristicId: fact.evidence?.characteristicId,
        page: fact.evidence?.page,
      },
    );
    addRelation(
      'project_has_feature',
      'quotation_project',
      project.id,
      'product_feature',
      fact.id,
    );
    addFactEvidence({
      fact,
      sourcesById,
      addEntity,
      addRelation,
    });
  }

  addComponentContextEvidence({
    snapshot: project.technicalBom?.componentContextSnapshot,
    factsByKey,
    sourcesById,
    addEntity,
    addRelation,
  });

  const selectedCandidate = project.pbomMatch?.candidates.find(
    (candidate) =>
      candidate.candidateKey === project.selectedPbomCandidateKey ||
      candidate.localRootId === project.selectedPbomRootId,
  );
  const pbomRootKey =
    project.selectedPbomRootId ??
    project.technicalBom?.sourcePbomRootId ??
    selectedCandidate?.localRootId ??
    project.selectedPbomCandidateKey;

  if (pbomRootKey) {
    addEntity(
      'pbom_root',
      pbomRootKey,
      selectedCandidate?.itemNumber
        ? `PBOM · ${selectedCandidate.itemNumber}`
        : `PBOM · ${selectedCandidate?.name ?? pbomRootKey}`,
      {
        root_external_key: pbomRootKey,
        candidate_key:
          selectedCandidate?.candidateKey ?? project.selectedPbomCandidateKey,
        item_number: selectedCandidate?.itemNumber,
        name: selectedCandidate?.name,
        version: selectedCandidate?.version,
        match_score: selectedCandidate?.score,
        match_confidence: selectedCandidate?.confidence,
        selected: true,
      },
      `bom.pbom_root:${pbomRootKey}`,
      {
        matchRunId: project.currentPbomMatchRunId,
        matchId: project.currentPbomMatchId,
        warningCount: project.pbomMatch?.warnings.length ?? 0,
      },
    );
    addRelation(
      'project_selects_pbom_root',
      'quotation_project',
      project.id,
      'pbom_root',
      pbomRootKey,
    );

    for (const fact of project.facts) {
      const matchStatus = selectedCandidate?.featureDifferences.find(
        (difference) => difference.featureKey === fact.key,
      )?.status;
      addRelation(
        'root_has_feature',
        'pbom_root',
        pbomRootKey,
        'product_feature',
        fact.id,
        { match_status: matchStatus ?? 'input' },
        `bom.pbom_match:${project.currentPbomMatchId ?? project.id}`,
      );
    }
  }

  if (project.technicalBom) {
    const technical = project.technicalBom;
    const contextCounts = technicalContextCounts(
      technical.componentContextSnapshot,
    );
    addEntity(
      'technical_bom_revision',
      technical.id,
      `技术 BOM R${technical.revisionNo} · ${technical.status}`,
      {
        revision_no: technical.revisionNo,
        status: technical.status,
        source_pbom_root_id: technical.sourcePbomRootId,
        line_count: technical.lineCount,
        structure_node_count: technical.structureSnapshot.nodes.length,
        fact_count: technical.factSnapshot.length,
        characteristic_count: contextCounts.characteristics,
        observation_count: contextCounts.observations,
        validation_issue_count: technical.validationIssues.length,
        validation_error_count: technical.validationIssues.filter(
          (issue) => issue.severity === 'error',
        ).length,
      },
      `bom.quick_quote_technical_bom_revision:${technical.id}`,
    );
    addRelation(
      'project_generates_technical_bom',
      'quotation_project',
      project.id,
      'technical_bom_revision',
      technical.id,
    );
  }

  if (costing) {
    const unpricedCount =
      costing.lines?.filter((line) => line.unitPrice === undefined).length ?? 0;
    addEntity(
      'costing_revision',
      costing.id,
      `成本版本 R${costing.revisionNo} · ${costing.status}`,
      {
        revision_no: costing.revisionNo,
        status: costing.status,
        currency: costing.assumptions.currency,
        tax_rate: costing.assumptions.taxRate,
        scrap_rate: costing.assumptions.scrapRate,
        material_cost: costing.summary.materialCost,
        manufacturing_cost: costing.summary.manufacturingCost,
        sales_cost: costing.summary.salesCost,
        subtotal: costing.summary.subtotal,
        tax_amount: costing.summary.taxAmount,
        total: costing.summary.total,
        gross_margin_rate: costing.summary.grossMarginRate,
        unpriced_count: unpricedCount,
      },
      `bom.quick_quote_costing_revision:${costing.id}`,
    );
    addRelation(
      'technical_bom_costed_by',
      'technical_bom_revision',
      costing.technicalBomRevisionId,
      'costing_revision',
      costing.id,
    );
  }

  if (quotation) {
    addEntity(
      'quotation_revision',
      quotation.id,
      `${quotation.quotationNo} · R${quotation.revisionNo}`,
      {
        quotation_no: quotation.quotationNo,
        revision_no: quotation.revisionNo,
        status: quotation.status,
        customer_name: quotation.customerName,
        currency: quotation.currency,
        amount: quotation.amount,
        tax_amount: quotation.taxAmount,
        total: quotation.total,
        gross_margin_rate: quotation.grossMarginRate,
        valid_until: quotation.validUntil,
      },
      `bom.quick_quote_quotation_revision:${quotation.id}`,
    );
    addRelation(
      'costing_generates_quotation',
      'costing_revision',
      quotation.costingRevisionId,
      'quotation_revision',
      quotation.id,
    );
  }

  addProjectMaterialSummaries({
    projectId: project.id,
    technicalRevisionId: project.technicalBom?.id,
    technicalLines: project.technicalBom?.lines ?? [],
    costingLines: costing?.lines ?? [],
    addEntity,
    addRelation,
  });

  return {
    sourcePlugin: 'bom',
    domainKey: 'quick-quotation',
    sourceVersion: [
      `project-r${project.revision}`,
      project.technicalBom
        ? `tbom-r${project.technicalBom.revisionNo}`
        : undefined,
      costing ? `cost-r${costing.revisionNo}` : undefined,
      quotation ? `quote-r${quotation.revisionNo}` : undefined,
    ]
      .filter((item): item is string => Boolean(item))
      .join('.'),
    manifest: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
    resourceDescriptor: {
      role: 'business_object',
      displayName: `${project.projectNo} · ${project.name}`,
      businessObjectType: 'quotation_project',
      businessObjectKey: project.projectNo,
      ...(project.customerName ? { description: project.customerName } : {}),
    },
    datasetDescriptor: {
      role: 'dataset',
      displayName: 'BOM 快速报价业务对象',
      description: '同一组织下按报价项目分区维护的 BOM 快速报价语义数据集。',
    },
    semanticContext: jsonObject({
      projectId: project.id,
      projectNo: project.projectNo,
      superBomVersionId: project.superBomVersionId,
      pbomMatchRunId: project.currentPbomMatchRunId,
      pbomMatchId: project.currentPbomMatchId,
      selectedPbomRootId: pbomRootKey,
      technicalBomRevisionId: project.technicalBom?.id,
      costingRevisionId: costing?.id,
      quotationRevisionId: quotation?.id,
      ontologyDefinition: {
        adapterId: BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID,
        definitionResourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
        semanticVersion:
          BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
        baseIri: BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
      },
      projection: {
        mode: 'semantic_core',
        authoritativeSource: 'bom-plugin',
        evidenceStorage: 'reference_only',
      },
    }),
    entities: [...entities.values()],
    relations: [...relations.values()],
    actions: [],
  };
}

type AddEntity = (
  entityTypeCode: string,
  externalKey: string,
  displayName: string,
  attributes: Record<string, unknown>,
  provenanceRef: string,
  evidence?: Record<string, unknown>,
  options?: { compact?: boolean },
) => void;

type AddRelation = (
  relationTypeCode: string,
  sourceEntityTypeCode: string,
  sourceExternalKey: string,
  targetEntityTypeCode: string,
  targetExternalKey: string,
  attributes?: Record<string, unknown>,
  provenanceRef?: string,
) => void;

function addSourceDocument(
  addEntity: AddEntity,
  project: QuickQuotationProjectDetailDto,
  source: QuickQuotationSourceDocumentDto,
) {
  addEntity(
    'source_document',
    source.id,
    source.name,
    {
      document_type: source.type,
      name: source.name,
      status: source.status,
      drawing_document_id: source.drawingDocumentId,
      extraction_run_id: source.materialExtraction?.runId,
    },
    `bom.quick_quotation_source_document:${source.id}`,
    {
      projectId: project.id,
      drawingDocumentId: source.drawingDocumentId,
      understoodFileId: source.understoodFileId,
      fileAssetId: source.fileAssetId,
    },
  );
}

function addFactEvidence(input: {
  fact: ConfigurationFactDto;
  sourcesById: Map<string, QuickQuotationSourceDocumentDto>;
  addEntity: AddEntity;
  addRelation: AddRelation;
}) {
  const { fact, sourcesById, addEntity, addRelation } = input;
  const evidence = fact.evidence;
  if (!evidence) return;
  const characteristicKey =
    evidence.characteristicId ?? `fact-characteristic:${fact.id}`;
  const observationKey = `fact-observation:${fact.id}`;
  addEntity(
    'material_characteristic',
    characteristicKey,
    `${fact.key} · ${displayFactValue(fact.value)}`,
    {
      attribute_code: fact.key,
      normalized_value: fact.value,
      display_value: displayFactValue(fact.value),
      status: fact.status,
      confidence: fact.confidence,
    },
    `bom.drawing_material_characteristic:${characteristicKey}`,
    {
      documentId: evidence.documentId,
      runId: evidence.runId,
      page: evidence.page,
      evidenceText: evidence.evidenceText,
      box: evidence.box,
    },
  );
  addEntity(
    'drawing_observation',
    observationKey,
    `${fact.key} · 图纸证据`,
    {
      attribute_code: fact.key,
      raw_value: displayFactValue(fact.value),
      page: evidence.page,
      confidence: fact.confidence,
      evidence_text: evidence.evidenceText,
      locator: evidence.box,
      run_id: evidence.runId,
    },
    `bom.quick_quotation_configuration_fact:${fact.id}`,
    {
      documentId: evidence.documentId,
      characteristicId: evidence.characteristicId,
    },
  );
  addRelation(
    'observation_supports_characteristic',
    'drawing_observation',
    observationKey,
    'material_characteristic',
    characteristicKey,
  );
  addRelation(
    'characteristic_confirms_feature',
    'material_characteristic',
    characteristicKey,
    'product_feature',
    fact.id,
  );
  const source = findEvidenceSource(sourcesById, evidence.documentId);
  if (source) {
    addRelation(
      'source_document_has_observation',
      'source_document',
      source.id,
      'drawing_observation',
      observationKey,
    );
  }
}

function addComponentContextEvidence(input: {
  snapshot?: TechnicalBomComponentContextSnapshotV1;
  factsByKey: Map<string, ConfigurationFactDto[]>;
  sourcesById: Map<string, QuickQuotationSourceDocumentDto>;
  addEntity: AddEntity;
  addRelation: AddRelation;
}) {
  const { snapshot, factsByKey, sourcesById, addEntity, addRelation } = input;
  if (!snapshot) return;
  const characteristics = [
    ...snapshot.components.flatMap((component) =>
      component.attributes.map((characteristic) => ({
        ...characteristic,
        componentPath: component.componentPath,
      })),
    ),
    ...snapshot.supplementalAttributes.map((characteristic) => ({
      ...characteristic,
      componentPath: 'root',
    })),
  ];

  for (const characteristic of characteristics) {
    addEntity(
      'material_characteristic',
      characteristic.characteristicId,
      `${characteristic.attributeCode} · ${characteristic.displayValue}`,
      {
        attribute_code: characteristic.attributeCode,
        normalized_value: characteristic.normalizedValue,
        display_value: characteristic.displayValue,
        unit: characteristic.unit,
        status: characteristic.status,
        confidence: characteristic.confidence,
        component_path: characteristic.componentPath,
      },
      `bom.drawing_material_characteristic:${characteristic.characteristicId}`,
      {
        sourceDocumentId: characteristic.sourceDocumentId,
        origin: characteristic.origin,
      },
    );
    const source = findEvidenceSource(
      sourcesById,
      characteristic.sourceDocumentId,
    );
    for (const observation of characteristic.evidence) {
      addEntity(
        'drawing_observation',
        observation.observationId,
        `${characteristic.attributeCode} · 第 ${observation.page} 页证据`,
        {
          attribute_code: characteristic.attributeCode,
          raw_value: observation.evidenceText,
          page: observation.page,
          confidence: observation.confidence,
          evidence_text: observation.evidenceText,
          locator: observation.locator,
          component_path: characteristic.componentPath,
        },
        `bom.drawing_attribute_observation:${observation.observationId}`,
        {
          sourceDocumentId: characteristic.sourceDocumentId,
        },
      );
      addRelation(
        'observation_supports_characteristic',
        'drawing_observation',
        observation.observationId,
        'material_characteristic',
        characteristic.characteristicId,
      );
      if (source) {
        addRelation(
          'source_document_has_observation',
          'source_document',
          source.id,
          'drawing_observation',
          observation.observationId,
        );
      }
    }
    for (const fact of factsByKey.get(characteristic.attributeCode) ?? []) {
      addRelation(
        'characteristic_confirms_feature',
        'material_characteristic',
        characteristic.characteristicId,
        'product_feature',
        fact.id,
      );
    }
  }
}

function addProjectMaterialSummaries(input: {
  projectId: string;
  technicalRevisionId?: string;
  technicalLines: TechnicalBomLineDto[];
  costingLines: QuickCostingLineDto[];
  addEntity: AddEntity;
  addRelation: AddRelation;
}) {
  const {
    projectId,
    technicalRevisionId,
    technicalLines,
    costingLines,
    addEntity,
    addRelation,
  } = input;
  if (!technicalRevisionId) return;
  const groups = new Map<
    string,
    {
      description: string;
      technicalQuantity: number;
      technicalUnits: Set<string>;
      technicalOccurrences: number;
      costingQuantity: number;
      costingUnits: Set<string>;
      unitPrices: Set<number>;
      materialCost: number;
      scrapCost: number;
      totalCost: number;
      statuses: Set<PricingStatus>;
      costingOccurrences: number;
    }
  >();

  for (const line of technicalLines) {
    if (!line.materialNo) continue;
    const group = groups.get(line.materialNo) ?? {
      description: line.description,
      technicalQuantity: 0,
      technicalUnits: new Set<string>(),
      technicalOccurrences: 0,
      costingQuantity: 0,
      costingUnits: new Set<string>(),
      unitPrices: new Set<number>(),
      materialCost: 0,
      scrapCost: 0,
      totalCost: 0,
      statuses: new Set<PricingStatus>(),
      costingOccurrences: 0,
    };
    group.technicalQuantity += line.quantity;
    group.technicalUnits.add(line.unit);
    group.technicalOccurrences += 1;
    groups.set(line.materialNo, group);
  }

  for (const line of costingLines) {
    if (!line.materialNo) continue;
    const group = groups.get(line.materialNo) ?? {
      description: line.description,
      technicalQuantity: 0,
      technicalUnits: new Set<string>(),
      technicalOccurrences: 0,
      costingQuantity: 0,
      costingUnits: new Set<string>(),
      unitPrices: new Set<number>(),
      materialCost: 0,
      scrapCost: 0,
      totalCost: 0,
      statuses: new Set<PricingStatus>(),
      costingOccurrences: 0,
    };
    group.costingQuantity += line.quantity;
    group.costingUnits.add(line.unit);
    if (line.unitPrice !== undefined) group.unitPrices.add(line.unitPrice);
    group.materialCost += line.materialCost;
    group.scrapCost += line.scrapCost;
    group.totalCost += line.totalCost;
    group.statuses.add(line.pricingStatus);
    group.costingOccurrences += 1;
    groups.set(line.materialNo, group);
  }

  for (const [materialNo, group] of groups) {
    const units = new Set([...group.technicalUnits, ...group.costingUnits]);
    const unit = units.size === 1 ? [...units][0] : 'mixed';
    const pricingStatus =
      group.statuses.size === 0
        ? undefined
        : group.statuses.has('unpriced')
          ? 'unpriced'
          : group.statuses.has('estimated_pending')
            ? 'estimated_pending'
          : group.statuses.has('manual')
            ? 'manual'
            : group.statuses.has('estimated_confirmed')
              ? 'estimated_confirmed'
              : 'priced';
    const summaryKey = materialNo;
    addEntity(
      'project_material_summary',
      summaryKey,
      `${materialNo} · ${group.description}`,
      {
        material_no: materialNo,
        unit,
        technical_quantity: group.technicalQuantity,
        technical_occurrence_count: group.technicalOccurrences,
        costing_quantity: group.costingOccurrences
          ? group.costingQuantity
          : undefined,
        unit_price:
          group.unitPrices.size === 1 ? [...group.unitPrices][0] : undefined,
        material_cost: group.costingOccurrences
          ? group.materialCost
          : undefined,
        scrap_cost: group.costingOccurrences ? group.scrapCost : undefined,
        total_cost: group.costingOccurrences ? group.totalCost : undefined,
        pricing_status: pricingStatus,
      },
      `bom.quick_quote_material_summary:${projectId}:${materialNo}`,
      undefined,
      { compact: true },
    );
    addRelation(
      'project_has_material_summary',
      'quotation_project',
      projectId,
      'project_material_summary',
      summaryKey,
    );
  }
}

function findEvidenceSource(
  sourcesById: Map<string, QuickQuotationSourceDocumentDto>,
  documentId?: string,
): QuickQuotationSourceDocumentDto | undefined {
  if (!documentId) return undefined;
  const direct = sourcesById.get(documentId);
  if (direct) return direct;
  return [...sourcesById.values()].find(
    (source) => source.drawingDocumentId === documentId,
  );
}

function technicalContextCounts(
  snapshot?: TechnicalBomComponentContextSnapshotV1,
): {
  characteristics: number;
  observations: number;
} {
  if (!snapshot) return { characteristics: 0, observations: 0 };
  const characteristics = [
    ...snapshot.components.flatMap((component) => component.attributes),
    ...snapshot.supplementalAttributes,
  ];
  return {
    characteristics: characteristics.length,
    observations: characteristics.reduce(
      (count, characteristic) => count + characteristic.evidence.length,
      0,
    ),
  };
}

function entityKey(entityTypeCode: string, externalKey: string): string {
  return `${entityTypeCode}:${externalKey}`;
}

function displayFactValue(value: QuickQuotationFactValue): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

function jsonObject(input: Record<string, unknown>): BomOntologyJsonObject {
  const result: BomOntologyJsonObject = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    result[key] = jsonValue(value);
  }
  return result;
}

function jsonValue(value: unknown): BomOntologyJsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => jsonValue(item));
  }
  if (typeof value === 'object') {
    const result: BomOntologyJsonObject = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      result[key] = jsonValue(item);
    }
    return result;
  }
  return String(value);
}

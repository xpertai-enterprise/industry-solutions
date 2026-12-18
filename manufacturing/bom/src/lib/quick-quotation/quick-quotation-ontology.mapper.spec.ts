import {
  defaultQuickQuotationOntologyResourceId,
  mapQuickQuotationOntology,
} from './quick-quotation-ontology.mapper';
import { BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST } from './quick-quotation-ontology.manifest';
import type {
  QuickCostingRevisionDto,
  QuickQuotationProjectDetailDto,
  QuickQuotationRevisionDto,
} from './quick-quotation.types';

describe('Quick quotation ontology projection', () => {
  it('projects the evidence-to-quotation chain without inventing missing records', () => {
    const project = quotationProjectFixture();
    const costing = costingFixture();
    const quotation = quotationFixture();

    const payload = mapQuickQuotationOntology({
      project,
      costing,
      quotation,
    });

    expect(payload).toMatchObject({
      sourcePlugin: 'bom',
      domainKey: 'quick-quotation',
      sourceVersion: 'project-r7.tbom-r3.cost-r2.quote-r1',
      manifest: {
        adapterId: 'bom.quick_quotation',
        version: {
          semanticVersion: '1.1.1',
        },
        actionTypes: [],
      },
      resourceDescriptor: {
        role: 'business_object',
        displayName: 'QQ-2026-0008 · 30kW motor',
        businessObjectType: 'quotation_project',
        businessObjectKey: 'QQ-2026-0008',
        description: 'Example customer',
      },
      semanticContext: {
        ontologyDefinition: {
          adapterId: 'bom.quick_quotation',
          definitionResourceId: 'bom-quick-quotation-ontology',
          semanticVersion: '1.1.1',
        },
        projection: {
          mode: 'semantic_core',
          authoritativeSource: 'bom-plugin',
          evidenceStorage: 'reference_only',
        },
      },
      actions: [],
    });
    expect(payload.entities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityTypeCode: 'drawing_observation',
          externalKey: 'observation-1',
        }),
        expect.objectContaining({
          entityTypeCode: 'material_characteristic',
          externalKey: 'characteristic-1',
        }),
        expect.objectContaining({
          entityTypeCode: 'pbom_root',
          externalKey: 'pbom-root-1',
        }),
        expect.objectContaining({
          entityTypeCode: 'project_material_summary',
          externalKey: 'STA-200L-30KW',
        }),
        expect.objectContaining({
          entityTypeCode: 'quotation_revision',
          externalKey: 'quotation-1',
        }),
      ]),
    );
    expect(payload.relations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relationTypeCode: 'source_document_has_observation',
        }),
        expect.objectContaining({
          relationTypeCode: 'observation_supports_characteristic',
        }),
        expect.objectContaining({
          relationTypeCode: 'characteristic_confirms_feature',
        }),
        expect.objectContaining({
          relationTypeCode: 'project_selects_pbom_root',
        }),
        expect.objectContaining({
          relationTypeCode: 'project_has_material_summary',
        }),
        expect.objectContaining({
          relationTypeCode: 'costing_generates_quotation',
        }),
      ]),
    );
    expect(
      payload.entities.some((entity) => entity.entityTypeCode === 'material'),
    ).toBe(false);
    expect(
      payload.entities.some(
        (entity) => entity.entityTypeCode === 'technical_bom_line',
      ),
    ).toBe(false);
    expect(
      payload.entities.some((entity) => entity.entityTypeCode === 'pbom_node'),
    ).toBe(false);
    expect(
      payload.entities.some(
        (entity) => entity.entityTypeCode === 'costing_line',
      ),
    ).toBe(false);
    expect(
      payload.entities.find(
        (entity) => entity.entityTypeCode === 'project_material_summary',
      ),
    ).toMatchObject({
      externalKey: 'STA-200L-30KW',
      attributes: {
        material_no: 'STA-200L-30KW',
        unit: 'EA',
        technical_quantity: 1,
        technical_occurrence_count: 1,
        costing_quantity: 12,
        unit_price: 83.333333,
        material_cost: 1000,
        scrap_cost: 20,
        total_cost: 1020,
        pricing_status: 'priced',
      },
    });
    expect(
      payload.relations.find(
        (relation) =>
          relation.relationTypeCode === 'project_has_material_summary',
      ),
    ).toMatchObject({
      source: {
        entityTypeCode: 'quotation_project',
        externalKey: 'project-1',
      },
      target: {
        entityTypeCode: 'project_material_summary',
        externalKey: 'STA-200L-30KW',
      },
    });
    expect(
      payload.entities.find(
        (entity) => entity.entityTypeCode === 'technical_bom_revision',
      )?.attributes,
    ).toMatchObject({
      line_count: 1,
      structure_node_count: 0,
      fact_count: 1,
      characteristic_count: 1,
      observation_count: 1,
      validation_issue_count: 0,
      validation_error_count: 0,
    });
    const technicalRevision = payload.entities.find(
      (entity) => entity.entityTypeCode === 'technical_bom_revision',
    );
    expect(technicalRevision?.attributes).not.toHaveProperty(
      'structure_snapshot',
    );
    expect(technicalRevision?.attributes).not.toHaveProperty(
      'component_context_snapshot',
    );
    expect(
      payload.entities.every((entity) =>
        (entity.provenance ?? []).every((entry) => !entry.evidence),
      ),
    ).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBeLessThan(
      100_000,
    );

    const entityTypes = new Map(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes.map((entityType) => [
        entityType.code,
        entityType,
      ]),
    );
    const relationTypes = new Map(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.relationTypes.map(
        (relationType) => [relationType.code, relationType],
      ),
    );
    for (const entity of payload.entities) {
      const entityType = entityTypes.get(entity.entityTypeCode);
      expect(entityType).toBeDefined();
      const declaredAttributes = new Set(
        entityType?.attributes.map((attribute) => attribute.code),
      );
      for (const attributeCode of Object.keys(entity.attributes)) {
        expect(declaredAttributes).toContain(attributeCode);
      }
    }
    for (const relation of payload.relations) {
      const relationType = relationTypes.get(relation.relationTypeCode);
      expect(relationType).toMatchObject({
        sourceEntityTypeCode: relation.source.entityTypeCode,
        targetEntityTypeCode: relation.target.entityTypeCode,
      });
      const declaredAttributes = new Set(
        relationType?.attributes.map((attribute) => attribute.code),
      );
      for (const attributeCode of Object.keys(relation.attributes ?? {})) {
        expect(declaredAttributes).toContain(attributeCode);
      }
    }
  });

  it('combines repeated technical and costing lines into one material summary', () => {
    const project = quotationProjectFixture();
    const costing = costingFixture();
    const technicalLine = project.technicalBom?.lines?.[0];
    const costingLine = costing.lines?.[0];
    if (!project.technicalBom || !technicalLine || !costingLine) {
      throw new Error('Ontology aggregation fixture is incomplete');
    }
    project.technicalBom.lines = [
      technicalLine,
      {
        ...technicalLine,
        id: 'technical-line-2',
        lineKey: 'L2',
        quantity: 2,
        sourceNodeKey: 'node-2',
      },
    ];
    costing.lines = [
      costingLine,
      {
        ...costingLine,
        id: 'costing-line-2',
        technicalBomLineId: 'technical-line-2',
        quantity: 24,
        materialCost: 2000,
        scrapCost: 40,
        totalCost: 2040,
      },
    ];

    const payload = mapQuickQuotationOntology({ project, costing });
    const materialSummary = payload.entities.find(
      (entity) => entity.entityTypeCode === 'project_material_summary',
    );

    expect(materialSummary?.attributes).toMatchObject({
      technical_quantity: 3,
      technical_occurrence_count: 2,
      costing_quantity: 36,
      material_cost: 3000,
      scrap_cost: 60,
      total_cost: 3060,
    });
    expect(
      payload.entities.filter(
        (entity) => entity.entityTypeCode === 'project_material_summary',
      ),
    ).toHaveLength(1);
    expect(
      payload.relations.filter(
        (relation) =>
          relation.relationTypeCode === 'project_has_material_summary',
      ),
    ).toHaveLength(1);
  });

  it('uses one stable organization dataset resource id for every project', () => {
    expect(defaultQuickQuotationOntologyResourceId('QQ / 2026 / 0008')).toBe(
      'bom-quick-quotation-dataset',
    );
    expect(defaultQuickQuotationOntologyResourceId('报价项目')).toBe(
      'bom-quick-quotation-dataset',
    );
  });

  it('keeps a 116-line project semantic projection below the default JSON request limit', () => {
    const project = quotationProjectFixture();
    const costing = costingFixture();
    const sourceTechnicalLine = project.technicalBom?.lines?.[0];
    const sourceCostingLine = costing.lines?.[0];
    if (!project.technicalBom || !sourceTechnicalLine || !sourceCostingLine) {
      throw new Error('Ontology size fixture is incomplete');
    }
    project.technicalBom.lineCount = 116;
    project.technicalBom.lines = Array.from({ length: 116 }, (_, index) => ({
      ...sourceTechnicalLine,
      id: `technical-line-${index + 1}`,
      lineKey: `L${index + 1}`,
      materialNo: `MAT-${String(index + 1).padStart(4, '0')}`,
      sourceNodeKey: `node-${index + 1}`,
    }));
    costing.lines = Array.from({ length: 116 }, (_, index) => ({
      ...sourceCostingLine,
      id: `costing-line-${index + 1}`,
      technicalBomLineId: `technical-line-${index + 1}`,
      materialNo: `MAT-${String(index + 1).padStart(4, '0')}`,
    }));

    const payload = mapQuickQuotationOntology({ project, costing });

    expect(
      payload.entities.some(
        (entity) => entity.entityTypeCode === 'technical_bom_line',
      ),
    ).toBe(false);
    expect(
      payload.entities.filter(
        (entity) => entity.entityTypeCode === 'project_material_summary',
      ),
    ).toHaveLength(116);
    expect(
      payload.relations.filter(
        (relation) =>
          relation.relationTypeCode === 'project_has_material_summary',
      ),
    ).toHaveLength(116);
    expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBeLessThan(
      100_000,
    );
  });
});

function quotationProjectFixture(): QuickQuotationProjectDetailDto {
  return {
    id: 'project-1',
    projectNo: 'QQ-2026-0008',
    name: '30kW motor',
    customerName: 'Example customer',
    familyId: 'family-1',
    superBomVersionId: 'super-bom-version-1',
    status: 'closed',
    quantity: 12,
    revision: 7,
    currentPbomMatchRunId: 'match-run-1',
    currentPbomMatchId: 'match-1',
    selectedPbomRootId: 'pbom-root-1',
    selectedPbomCandidateKey: 'candidate-1',
    currentTechnicalRevisionId: 'technical-1',
    currentCostingRevisionId: 'costing-1',
    currentQuotationRevisionId: 'quotation-1',
    family: {
      id: 'family-1',
      code: 'MOTOR_STD',
      name: 'Standard motor',
      status: 'active',
    },
    version: {
      id: 'super-bom-version-1',
      familyId: 'family-1',
      version: '2.1.0',
      status: 'published',
      revision: 2,
    },
    features: [],
    featureBindings: [],
    facts: [
      {
        id: 'fact-1',
        projectId: 'project-1',
        key: 'rated_power',
        value: 30,
        sourceType: 'drawing',
        status: 'confirmed',
        confidence: 0.98,
        evidence: {
          documentId: 'source-1',
          runId: 'run-1',
          characteristicId: 'characteristic-1',
          page: 1,
          evidenceText: '30 kW',
          box: { x: 0.6, y: 0.7, width: 0.1, height: 0.04 },
        },
        revision: 1,
      },
    ],
    sources: [
      {
        id: 'source-1',
        projectId: 'project-1',
        type: 'drawing',
        name: 'motor.pdf',
        drawingDocumentId: 'drawing-1',
        status: 'ready',
        materialExtraction: {
          documentId: 'drawing-1',
          runId: 'run-1',
          status: 'succeeded',
          observationCount: 1,
          characteristicCount: 1,
          issueCount: 0,
          confirmedCount: 1,
        },
      },
    ],
    pbomMatch: {
      runId: 'match-run-1',
      matchId: 'match-1',
      status: 'selected',
      selectedRootId: 'pbom-root-1',
      selectedCandidateKey: 'candidate-1',
      warnings: [],
      candidates: [
        {
          rank: 1,
          candidateKey: 'candidate-1',
          localRootId: 'pbom-root-1',
          detailAvailable: true,
          itemNumber: 'MOTOR-YE3-200L-4',
          name: 'YE3-200L-4',
          version: 'A',
          score: 0.94,
          confidence: 0.91,
          decision: 'matched',
          differenceCount: 0,
          eligible: true,
          disqualificationReasons: [],
          featureDifferences: [
            {
              featureKey: 'rated_power',
              targetValue: '30',
              pbomValue: '30',
              status: 'matched',
              requiredForMatch: true,
            },
          ],
          roleCoverage: {
            required: 1,
            matched: 1,
            missingRoleKeys: [],
          },
        },
      ],
    },
    technicalBom: {
      id: 'technical-1',
      projectId: 'project-1',
      revisionNo: 3,
      status: 'locked',
      sourceSuperBomVersionId: 'super-bom-version-1',
      sourcePbomRootId: 'pbom-root-1',
      sourcePbomMatchRunId: 'match-run-1',
      sourcePbomMatchId: 'match-1',
      sourcePbomCandidateKey: 'candidate-1',
      structureSnapshot: {
        superBomVersionId: 'super-bom-version-1',
        nodes: [],
        derivedFacts: [],
      },
      factSnapshot: [
        {
          key: 'rated_power',
          value: 30,
          sourceType: 'drawing',
        },
      ],
      componentContextSnapshot: {
        schemaVersion: 1,
        sources: [
          {
            sourceDocumentId: 'source-1',
            drawingDocumentId: 'drawing-1',
            extractionRunId: 'run-1',
            categoryCode: 'motor_assembly_bom',
            registryVersion: '1.0.0',
          },
        ],
        components: [],
        supplementalAttributes: [
          {
            sourceDocumentId: 'source-1',
            characteristicId: 'characteristic-1',
            attributeCode: 'rated_power',
            normalizedValue: {
              kind: 'number',
              value: 30,
            },
            displayValue: '30 kW',
            unit: 'kW',
            status: 'confirmed',
            confidence: 0.98,
            origin: 'direct',
            evidence: [
              {
                observationId: 'observation-1',
                page: 1,
                locator: {
                  sourceType: 'pdf',
                  page: 1,
                  coordinateSpace: 'canonical_page_normalized_0_1',
                  box: { x: 0.6, y: 0.7, width: 0.1, height: 0.04 },
                },
                evidenceText: '30 kW',
                confidence: 0.98,
              },
            ],
          },
        ],
        excludedCounts: {
          unvalidated: 0,
          rejected: 0,
        },
      },
      validationIssues: [],
      lineCount: 1,
      lines: [
        {
          id: 'technical-line-1',
          revisionId: 'technical-1',
          lineKey: 'L10',
          sourceNodeKey: 'node-10',
          sourceRoleKey: 'stator',
          projectionStatus: 'matched',
          projectionEvidence: ['rated_power=30'],
          nodeType: 'material',
          materialNo: 'STA-200L-30KW',
          description: 'Stator assembly',
          quantity: 1,
          unit: 'EA',
          position: 0,
          level: 1,
          status: 'active',
          sourceType: 'pbom',
          sourceReferences: ['pbom-root-1', 'node-10'],
          ruleTrace: [],
          revision: 1,
        },
      ],
    },
  };
}

function costingFixture(): QuickCostingRevisionDto {
  return {
    id: 'costing-1',
    projectId: 'project-1',
    technicalBomRevisionId: 'technical-1',
    revisionNo: 2,
    status: 'locked',
    assumptions: {
      currency: 'CNY',
      taxRate: 0.13,
      scrapRate: 0.02,
      laborCost: 100,
      depreciationCost: 20,
      energyCost: 30,
      otherManufacturingCost: 10,
      salesCost: 50,
    },
    summary: {
      materialCost: 1000,
      scrapCost: 20,
      manufacturingCost: 1160,
      salesCost: 50,
      subtotal: 1210,
      taxAmount: 157.3,
      total: 1367.3,
      grossMarginAmount: 100,
      grossMarginRate: 0.08,
      unpricedLineCount: 0,
    },
    lines: [
      {
        id: 'costing-line-1',
        costingRevisionId: 'costing-1',
        technicalBomLineId: 'technical-line-1',
        materialNo: 'STA-200L-30KW',
        description: 'Stator assembly',
        quantity: 12,
        unit: 'EA',
        unitPrice: 83.333333,
        priceListId: 'price-list-1',
        priceEntryId: 'price-entry-1',
        materialCost: 1000,
        scrapCost: 20,
        totalCost: 1020,
        pricingStatus: 'priced',
      },
    ],
  };
}

function quotationFixture(): QuickQuotationRevisionDto {
  return {
    id: 'quotation-1',
    projectId: 'project-1',
    costingRevisionId: 'costing-1',
    quotationNo: 'BJ-2026-0086',
    revisionNo: 1,
    status: 'locked',
    customerName: 'Example customer',
    validUntil: '2026-08-31T23:59:59+08:00',
    currency: 'CNY',
    amount: 1210,
    taxAmount: 157.3,
    total: 1367.3,
    grossMarginRate: 0.08,
  };
}

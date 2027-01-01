jest.mock("@xpert-ai/plugin-sdk", () => ({
  KnowledgebaseDocumentsRuntimeCapability: { id: "platform.knowledgebase.documents" },
  XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol("XPERT_RUNTIME_CAPABILITIES_TOKEN"),
  pluginArtifactTableName: (namespace: string, key: string) =>
    `plugin_${namespace}_${key}`,
}));

import { KnowledgebaseDocumentsRuntimeCapability } from "@xpert-ai/plugin-sdk";
import {
  CaseKnowledgeScopeEntity,
  CustomerKnowledgeFolderEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
} from "../../../infrastructure/entities";
import {
  buildCaseDocumentParserConfig,
  CaseKnowledgeScopeService,
  sourceTypeFromFolderPath,
} from "./case-knowledge-scope.service";

describe("CaseKnowledgeScopeService", () => {
  const scope = {
    tenantId: "tenant-1",
    organizationId: "org-1",
    userId: "user-1",
    xpertId: "xpert-1",
  };
  const lifecycleCase = {
    id: "11111111-1111-4111-8111-111111111111",
    caseNo: "CASE-001",
    customerCode: "CUST-001",
  };

  it("rejects Case folder initialization when the receiving Agent lacks a knowledge guard", async () => {
    const dataSource = { manager: { getRepository: () => repository({ findOne: async () => lifecycleCase }) } };
    const capabilities = { require: jest.fn() };
    const ensureAgentConnected = jest.fn(async () => ({ connectionGuardReady: false, layers: [] }));
    const service = new CaseKnowledgeScopeService(dataSource as never, capabilities as never, { ensureAgentConnected } as never, {} as never);
    await expect(service.ensureCaseScope({ workspaceId: "workspace-1", xpertId: "xpert-1", agentKey: "Custom_Agent",
      connectedKnowledgebaseIds: [], middlewareProviders: [], caseId: lifecycleCase.id, scope })).rejects.toMatchObject({ code: "knowledge_guard_required" });
    expect(ensureAgentConnected).toHaveBeenCalledWith(expect.objectContaining({ middlewareProviders: [] }));
    expect(capabilities.require).not.toHaveBeenCalled();
  });

  it("infers the governed source type from the physical source folder", () => {
    expect(sourceTypeFromFolderPath("customers/CUST-001/shared/02-技术协议")).toBe("technical_agreement");
    expect(sourceTypeFromFolderPath("customers/CUST-001/cases/CASE-001/99-其他资料")).toBe("other");
    expect(sourceTypeFromFolderPath("customers/CUST-001/shared")).toBeUndefined();
  });

  it("configures native Excel form parsing only under the platform default processor", () => {
    expect(
      buildCaseDocumentParserConfig("default", undefined, "form_document"),
    ).toEqual({
      transformerType: "default",
      textSplitterType: "recursive-character",
      textSplitter: { chunkSize: 5000, chunkOverlap: 500 },
      spreadsheet: expect.objectContaining({
        interpretation: "form_document",
        contextUnit: "workbook",
        oversizePolicy: "sheet",
        maxChunkTokens: 5000,
        emitCellAnchors: true,
      }),
    });
    expect(
      buildCaseDocumentParserConfig("default", undefined, "per_sheet"),
    ).toMatchObject({
      spreadsheet: expect.objectContaining({
        interpretation: "form_document",
        contextUnit: "sheet",
      }),
    });
    expect(
      buildCaseDocumentParserConfig("default", undefined, "records"),
    ).toMatchObject({
      spreadsheet: expect.objectContaining({
        interpretation: "records",
        contextUnit: "row",
      }),
    });
    expect(
      buildCaseDocumentParserConfig(
        "baidu-paddleocr-vl",
        "ocr-1",
        "form_document",
      ),
    ).toMatchObject({
      transformerType: "baidu-paddleocr-vl",
      transformerIntegration: "ocr-1",
      textSplitterType: "recursive-character",
      textSplitter: { chunkSize: 5000, chunkOverlap: 500 },
    });
    expect(
      buildCaseDocumentParserConfig(
        "baidu-paddleocr-vl",
        "ocr-1",
        "form_document",
      ),
    ).not.toHaveProperty("spreadsheet");
  });

  it("filters Case options by an exact customer before applying keyword search", async () => {
    const findAndCount = jest.fn(async () => [[{
      ...lifecycleCase,
      title: "Customer motor Case",
      revision: 7,
      updatedAt: new Date("2026-08-28T00:00:00.000Z"),
    }], 1]);
    const caseRepository = repository({
      findAndCount,
    });
    const caseScopeRepository = repository({
      find: async () => [{
        caseId: lifecycleCase.id,
        status: "active",
        revision: 2,
        layerFolders: {},
        validationIssues: [],
      }],
    });
    const manager = {
      getRepository: jest.fn((entity) => entity === LifecycleCaseEntity ? caseRepository : caseScopeRepository),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.listCaseScopes(scope, 1, 50, "motor", "CUST-001");

    const options = findAndCount.mock.calls[0]?.[0] as { where: Array<Record<string, unknown>> };
    expect(options.where).toHaveLength(2);
    expect(options.where).toEqual(expect.arrayContaining([
      expect.objectContaining({ customerCode: "CUST-001", caseNo: expect.any(Object) }),
      expect.objectContaining({ customerCode: "CUST-001", title: expect.any(Object) }),
    ]));
    expect(result).toMatchObject({
      total: 1,
      customerCode: "CUST-001",
      items: [{ id: lifecycleCase.id, customerCode: "CUST-001", status: "active" }],
    });
  });

  it("aggregates organization customer options on the server", async () => {
    const getRawMany = jest.fn(async () => [{
      customerCode: "CUST-001",
      caseCount: "3",
      updatedAt: "2026-08-28T00:00:00.000Z",
    }]);
    const queryBuilder = {
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getRawMany,
    };
    const caseRepository = repository({
      createQueryBuilder: jest.fn(() => queryBuilder),
    });
    const manager = {
      getRepository: jest.fn(() => caseRepository),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(service.listCaseCustomers(scope)).resolves.toEqual([{
      customerCode: "CUST-001",
      caseCount: 3,
      updatedAt: "2026-08-28T00:00:00.000Z",
    }]);
    expect(queryBuilder.where).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "tenant-1",
      organizationId: "org-1",
    }));
  });

  it.each([
    ["default", undefined],
    ["baidu-paddleocr-vl", "ocr-1"],
    ["baidu-unlimited-ocr", "ocr-2"],
  ] as const)(
    "passes explicit 5000/500 chunking for the %s processor",
    (processor, integrationId) => {
      expect(
        buildCaseDocumentParserConfig(processor, integrationId),
      ).toMatchObject({
        transformerType: processor,
        textSplitterType: "recursive-character",
        textSplitter: {
          chunkSize: 5000,
          chunkOverlap: 500,
        },
      });
    },
  );

  it.each([true, false])("creates validated Source folders while independent layers may be unavailable: %s", async allLayersReady => {
    let folderSequence = 0;
    const createdFolders = new Map<string, { id: string; name: string; folderPath: string; sourceType: string }>();
    const documents = {
      getDocumentStatus: jest.fn(async ({ documentIds }: { documentIds: string[] }) => ({ documents: documentIds.flatMap(id => createdFolders.has(id) ? [createdFolders.get(id)!] : []) })),
      createFolder: jest.fn(
        async ({
          knowledgebaseId,
          name,
          parentId,
        }: {
          knowledgebaseId: string;
          name: string;
          parentId?: string;
        }) => {
          const parent = parentId ? createdFolders.get(parentId) : undefined;
          const folder = { id: `folder-${name}-${(folderSequence += 1)}`, name, knowledgebaseId, sourceType: "folder",
            folderPath: parent ? [parent.folderPath, parent.name].filter(Boolean).join("/") : "" };
          createdFolders.set(folder.id, folder);
          return { knowledgebaseId, folder };
        },
      ),
    };
    const customerSaved: CustomerKnowledgeFolderEntity[] = [];
    const customerRepository = repository({
      findOne: async () => null,
      save: async (entity: CustomerKnowledgeFolderEntity) => {
        customerSaved.push(entity);
        return entity;
      },
    });
    const caseScopeRepository = repository({
      findOne: async () => null,
      save: async (entity: CaseKnowledgeScopeEntity) => entity,
    });
    const caseRepository = repository({ findOne: async () => lifecycleCase });
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === LifecycleCaseEntity
          ? caseRepository
          : entity === CustomerKnowledgeFolderEntity
            ? customerRepository
            : caseScopeRepository,
      ),
    };
    const dataSource = {
      manager,
      transaction: jest.fn(
        async (
          callback: (
            transactionManager: typeof manager,
          ) => Promise<CaseKnowledgeScopeEntity>,
        ) => callback(manager),
      ),
    };
    const capabilities = { require: jest.fn(() => documents) };
    const service = new CaseKnowledgeScopeService(
      dataSource as never,
      capabilities as never,
      {
        ensureAgentConnected: jest.fn(async () => ({
          layers: ["source", "requirement", "domain", "experience"].map(
            (key) => ({ key, connected: allLayersReady || key === "source", knowledgebaseId: `kb-${key}` }),
          ),
        })),
      } as never,
      {} as never,
    );

    const result = await service.ensureCaseScope({
      workspaceId: "workspace-1",
      xpertId: "xpert-1",
      agentKey: "Agent_LifecycleOrchestrator",
      connectedKnowledgebaseIds: [
        "kb-source",
        "kb-requirement",
        "kb-domain",
        "kb-experience",
      ],
      caseId: lifecycleCase.id,
      scope,
    });

    expect(capabilities.require).toHaveBeenCalledWith(KnowledgebaseDocumentsRuntimeCapability);
    expect(
      customerSaved.filter((item) => item.folderKind === "shared"),
    ).toHaveLength(allLayersReady ? 4 : 1);
    expect(result.status).toBe("active");
    expect(result.validationIssues).toHaveLength(allLayersReady ? 0 : 3);
    expect(documents.getDocumentStatus).toHaveBeenCalled();
    expect(customerSaved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          customerCode: "CUST-001",
          layer: "source",
          folderKind: "shared",
          folderPath: "customers/CUST-001/shared",
        }),
      ]),
    );
    expect(documents.createFolder).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgebaseId: "kb-source",
        name: "02-技术协议",
      }),
    );
    expect(result.layerFolders.source?.folderPath).toBe(
      "customers/CUST-001/cases/CASE-001",
    );
  });

  it("accepts a customer-shared source document for the current customer and rejects unrelated folders", async () => {
    const caseFolder = {
      knowledgebaseId: "kb-source",
      folderId: "folder-case",
      folderPath: "customers/CUST-001/cases/CASE-001",
    };
    const knowledgeScope = {
      caseId: lifecycleCase.id,
      customerCode: "CUST-001",
      status: "active",
      layerFolders: { source: caseFolder },
    };
    const caseScopeRepository = repository({
      findOne: async () => knowledgeScope,
    });
    const sourceRepository = repository({ findOne: async () => null });
    const customerRepository = repository({
      findOne: async () => ({
        customerCode: "CUST-001",
        layer: "source",
        folderKind: "shared",
        knowledgebaseId: "kb-source",
        folderId: "folder-shared",
        folderPath: "customers/CUST-001/shared",
      }),
    });
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === CustomerKnowledgeFolderEntity
          ? customerRepository
          : entity === LifecycleSourceDocumentEntity
            ? sourceRepository
          : caseScopeRepository,
      ),
    };
    const documents = {
      getDocumentStatus: jest.fn(async () => ({
        documents: [
          {
            id: "doc-shared",
            name: "General Specification.pdf",
            knowledgebaseId: "kb-source",
            parentId: "folder-agreement",
            folderPath: "customers/CUST-001/shared/02-技术协议",
            status: "finish",
          },
        ],
      })),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      { require: jest.fn(() => documents) } as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.requireSourceDocumentReference({
        caseId: lifecycleCase.id,
        knowledgebaseId: "kb-source",
        knowledgeDocumentId: "doc-shared",
        scope,
      }),
    ).resolves.toMatchObject({
      knowledgeDocumentId: "doc-shared",
      folderPathSnapshot: "customers/CUST-001/shared/02-技术协议",
    });

    documents.getDocumentStatus.mockResolvedValueOnce({
      documents: [
        {
          id: "doc-other",
          name: "Other Customer.pdf",
          knowledgebaseId: "kb-source",
          folderPath: "customers/OTHER/shared/02-技术协议",
          status: "finish",
        },
      ],
    });
    await expect(
      service.requireSourceDocumentReference({
        caseId: lifecycleCase.id,
        knowledgebaseId: "kb-source",
        knowledgeDocumentId: "doc-other",
        scope,
      }),
    ).rejects.toThrow("customer shared or current Case source folder");
  });

  it("accepts a source document copied by a governed inquiry handoff", async () => {
    const caseFolder = {
      knowledgebaseId: "kb-source",
      folderId: "folder-target-case",
      folderPath: "customers/CUST-001/cases/BOM-CASE-001",
    };
    const caseScopeRepository = repository({
      findOne: async () => ({
        caseId: "target-case",
        customerCode: "CUST-001",
        status: "active",
        layerFolders: { source: caseFolder },
      }),
    });
    const customerRepository = repository({
      findOne: async () => ({
        customerCode: "CUST-001",
        layer: "source",
        folderKind: "shared",
        knowledgebaseId: "kb-source",
        folderId: "folder-shared",
        folderPath: "customers/CUST-001/shared",
      }),
    });
    const sourceRepository = repository({
      findOne: async () => ({
        caseId: "target-case",
        knowledgebaseId: "kb-source",
        knowledgeDocumentId: "doc-inquiry",
      }),
    });
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === CustomerKnowledgeFolderEntity
          ? customerRepository
          : entity === LifecycleSourceDocumentEntity
            ? sourceRepository
            : caseScopeRepository,
      ),
    };
    const documents = {
      getDocumentStatus: jest.fn(async () => ({
        documents: [{
          id: "doc-inquiry",
          name: "Inquiry Agreement.pdf",
          knowledgebaseId: "kb-source",
          parentId: "folder-inquiry-source",
          folderPath: "customers/CUST-001/cases/INQUIRY-001/02-技术协议",
          status: "finish",
        }],
      })),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      { require: jest.fn(() => documents) } as never,
      {} as never,
      {} as never,
    );

    await expect(service.requireSourceDocumentReference({
      caseId: "target-case",
      knowledgebaseId: "kb-source",
      knowledgeDocumentId: "doc-inquiry",
      scope,
    })).resolves.toMatchObject({
      knowledgeDocumentId: "doc-inquiry",
      folderPathSnapshot: "customers/CUST-001/cases/INQUIRY-001/02-技术协议",
    });
  });

  it("resolves a lifecycle Source UUID without exposing knowledge identifiers to the Agent contract", async () => {
    const caseFolder = {
      knowledgebaseId: "kb-source",
      folderId: "folder-case",
      folderPath: "customers/CUST-001/cases/CASE-001",
    };
    const sourceId = "22222222-2222-4222-8222-222222222222";
    const caseScopeRepository = repository({
      findOne: async () => ({
        caseId: lifecycleCase.id,
        customerCode: "CUST-001",
        status: "active",
        layerFolders: { source: caseFolder },
      }),
    });
    const customerRepository = repository({
      findOne: async () => ({
        customerCode: "CUST-001",
        layer: "source",
        folderKind: "shared",
        knowledgebaseId: "kb-source",
        folderId: "folder-shared",
        folderPath: "customers/CUST-001/shared",
      }),
    });
    const sourceRepository = repository({
      findOne: async () => ({
        id: sourceId,
        caseId: lifecycleCase.id,
        sourceType: "technical_notice",
        status: "recognized",
        knowledgebaseId: "kb-source",
        knowledgeDocumentId: "knowledge-doc-notice",
      }),
    });
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === LifecycleSourceDocumentEntity
          ? sourceRepository
          : entity === CustomerKnowledgeFolderEntity
            ? customerRepository
            : caseScopeRepository,
      ),
    };
    const documents = {
      getDocumentStatus: jest.fn(async () => ({
        documents: [{
          id: "knowledge-doc-notice",
          name: "Engineering Change Notice.pdf",
          knowledgebaseId: "kb-source",
          parentId: "folder-case",
          folderPath: "customers/CUST-001/cases/CASE-001/05-技术通知单",
          status: "finish",
        }],
      })),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      { require: jest.fn(() => documents) } as never,
      {} as never,
      {} as never,
    );

    await expect(service.requireLifecycleSourceDocumentReference({
      caseId: lifecycleCase.id,
      sourceDocumentId: sourceId,
      scope,
    })).resolves.toMatchObject({
      knowledgebaseId: "kb-source",
      knowledgeDocumentId: "knowledge-doc-notice",
      name: "Engineering Change Notice.pdf",
    });
  });

  it("queries only Case links for public documents and rejects foreign keys before lookup", async () => {
    const caseFolder = { knowledgebaseId: "kb", folderPath: "customer/case", folderId: "case" };
    const sources = repository({
      find: async () => [{ knowledgeDocumentId: "linked" }],
      findOne: async () => null,
    });
    const manager = {
      getRepository: (entity: unknown) =>
        entity === LifecycleSourceDocumentEntity ? sources :
        entity === CustomerKnowledgeFolderEntity ? repository({ findOne: async () => ({
          ...caseFolder, folderPath: "customer/shared", folderKind: "shared", layer: "source",
        }) }) : repository({ findOne: async () => ({
          caseId: lifecycleCase.id, customerCode: "CUST-001", status: "active", layerFolders: { source: caseFolder },
        }) }),
    };
    const documents = {
      getDocumentStatus: jest.fn(async () => ({ documents: [
        { id: "linked", name: "Motor.pdf", folderPath: "customer/case/03-合同" },
        { id: "other", name: "Other.pdf", folderPath: "customer/case/03-合同" },
      ] })),
      listDocuments: jest.fn(),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never, { require: () => documents } as never, {} as never, {} as never,
    );
    const input = { caseId: lifecycleCase.id, scope, projectOnly: true };
    await expect(service.requireSourceDocumentReference({
      ...input, knowledgebaseId: "kb", knowledgeDocumentId: "other",
    })).rejects.toMatchObject({ code: "case_document_out_of_scope" });
    expect(documents.getDocumentStatus).not.toHaveBeenCalled();
    const result = await service.listEffectiveSourceDocuments({ ...input, search: "motor" });
    expect(documents.getDocumentStatus).toHaveBeenCalledWith({ knowledgebaseId: "kb", documentIds: ["linked"] });
    expect(documents.listDocuments).not.toHaveBeenCalled();
    expect(result.documents.map((d) => d.id)).toEqual(["linked"]);
    expect(result.counts).toMatchObject({ total: 1, scopes: { case_specific: 1, customer_shared: 0 } });
    expect((await service.listEffectiveSourceDocuments(input)).total).toBe(1);
    expect((await service.listEffectiveSourceDocuments({ ...input, search: "missing" })).total).toBe(0);
  });

  it("paginates inside the selected business folder and returns global tree counts", async () => {
    const caseFolder = {
      knowledgebaseId: "kb-source",
      folderId: "folder-case",
      folderPath: "customers/CUST-001/cases/CASE-001",
    };
    const sharedFolder = {
      customerCode: "CUST-001",
      layer: "source",
      folderKind: "shared",
      knowledgebaseId: "kb-source",
      folderId: "folder-shared",
      folderPath: "customers/CUST-001/shared",
    };
    const caseScopeRepository = repository({
      findOne: async () => ({
        caseId: lifecycleCase.id,
        customerCode: "CUST-001",
        status: "active",
        layerFolders: { source: caseFolder },
      }),
    });
    const sourceRepository = repository({ find: async () => [] });
    const customerRepository = repository({ findOne: async () => sharedFolder });
    const manager = {
      getRepository: jest.fn((entity) =>
        entity === CustomerKnowledgeFolderEntity
          ? customerRepository
          : entity === LifecycleSourceDocumentEntity
            ? sourceRepository
          : caseScopeRepository,
      ),
    };
    const agreementPath = `${sharedFolder.folderPath}/02-技术协议`;
    const documents = {
      listDocuments: jest.fn(async (input: { folderPath: string; pageSize: number }) => {
        const totals: Record<string, number> = {
          [caseFolder.folderPath]: 1,
          [sharedFolder.folderPath]: 2,
          [agreementPath]: 1,
        };
        const total = totals[input.folderPath] ?? 0;
        return {
          documents: input.folderPath === agreementPath
            ? [{
                id: "doc-agreement",
                name: "Technical Agreement.pdf",
                knowledgebaseId: "kb-source",
                folderPath: agreementPath,
                status: "finish",
                updatedAt: "2026-08-25T08:00:00.000Z",
              }]
            : [],
          total,
          page: 1,
          pageSize: input.pageSize,
        };
      }),
    };
    const service = new CaseKnowledgeScopeService(
      { manager } as never,
      { require: jest.fn(() => documents) } as never,
      {} as never,
      {} as never,
    );

    const result = await service.listEffectiveSourceDocuments({
      caseId: lifecycleCase.id,
      scope,
      page: 1,
      pageSize: 20,
      targetScope: "customer_shared",
      sourceType: "technical_agreement",
    });

    expect(result.documents).toEqual([
      expect.objectContaining({ id: "doc-agreement", folderPath: agreementPath }),
    ]);
    expect(result.total).toBe(1);
    expect(result.counts).toMatchObject({
      total: 3,
      scopes: { case_specific: 1, customer_shared: 2 },
      folders: {
        customer_shared: { technical_agreement: 1 },
        case_specific: { technical_agreement: 0 },
      },
    });
    expect(documents.listDocuments).toHaveBeenCalledWith(expect.objectContaining({
      folderPath: agreementPath,
      folderMode: "descendants",
      pageSize: 20,
    }));
    expect(documents.listDocuments).not.toHaveBeenCalledWith(expect.objectContaining({
      folderPath: `${caseFolder.folderPath}/02-技术协议`,
      pageSize: 20,
    }));
  });
});

function repository(overrides: Record<string, (...args: never[]) => unknown>) {
  return {
    create: jest.fn((value) => value),
    findOne: jest.fn(),
    save: jest.fn(),
    ...overrides,
  };
}

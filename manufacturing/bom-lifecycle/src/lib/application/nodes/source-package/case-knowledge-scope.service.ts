import { Inject, Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import {
  KnowledgebaseDocumentsRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type KnowledgebaseDocumentFile,
  type KnowledgebaseDocumentRecord,
  type KnowledgebaseDocumentsApi,
  type RuntimeCapabilityRegistry,
} from "@xpert-ai/plugin-sdk";
import { DataSource, ILike, In } from "typeorm";
import { DomainRuleViolation } from "../../../domain/errors";
import { SOURCE_DOCUMENT_TYPE_CATALOG } from "../../../domain/source-document-type.catalog";
import type {
  EvidenceSourceType,
  JsonObject,
  LifecycleScope,
} from "../../../domain/types";
import {
  CaseKnowledgeScopeEntity,
  CustomerKnowledgeFolderEntity,
  LifecycleCaseEntity,
  LifecycleSourceDocumentEntity,
  type CaseKnowledgeLayerFolders,
  type KnowledgeFolderReference,
} from "../../../infrastructure/entities";
import { toKnowledgeDocumentReference } from "./knowledge-document-reference";
import {
  FourLayerKnowledgeService,
  type FourLayerKnowledgeKey,
} from "../../capabilities/knowledge/four-layer-knowledge.service";
import { OcrIntegrationCatalogService } from "./ocr-integration-catalog.service";
import { scopedColumns, scopedWhere } from "../../core/scope";

export type CaseDocumentProcessor =
  | "default"
  | "baidu-paddleocr-vl"
  | "baidu-unlimited-ocr";
export type CaseSpreadsheetMode = "form_document" | "per_sheet" | "records";
export type SourceDocumentTargetScope = "case_specific" | "customer_shared";
export type SourceDocumentScopeFilter = SourceDocumentTargetScope | "all";

export interface EffectiveSourceDocumentCounts {
  total: number;
  scopes: Record<SourceDocumentTargetScope, number>;
  folders: Record<
    SourceDocumentTargetScope,
    Record<EvidenceSourceType, number>
  >;
}

export interface EffectiveSourceManifestDocument {
  origin: SourceDocumentTargetScope;
  knowledgebaseId: string;
  knowledgeDocumentId: string;
  name: string;
  folderPath: string | null;
  status: "registered" | "processing" | "recognized" | "failed";
  platformStatus?: string;
  chunkCount?: number;
  snapshotRevision?: string;
  processorType?: string;
}

const CASE_FOLDER_LAYERS: FourLayerKnowledgeKey[] = [
  "source",
  "requirement",
  "domain",
  "experience",
];
export const SOURCE_SUBFOLDERS: Array<[EvidenceSourceType, string]> =
  SOURCE_DOCUMENT_TYPE_CATALOG.map(({ sourceType, folderName }) => [
    sourceType,
    folderName,
  ]);

export function sourceTypeFromFolderPath(folderPath: string | null | undefined): EvidenceSourceType | undefined {
  const pathSegments = folderPath?.split("/").filter(Boolean) ?? [];
  const leaf = pathSegments[pathSegments.length - 1];
  return SOURCE_SUBFOLDERS.find(([, folderName]) => folderName === leaf)?.[0];
}

@Injectable()
export class CaseKnowledgeScopeService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities: RuntimeCapabilityRegistry,
    private readonly fourLayerKnowledge: FourLayerKnowledgeService,
    private readonly ocrIntegrations: OcrIntegrationCatalogService,
  ) {}

  async ensureCaseScope(input: {
    workspaceId: string;
    xpertId: string;
    agentKey: string;
    connectedKnowledgebaseIds: string[];
    middlewareProviders?: string[];
    caseId: string;
    scope: LifecycleScope;
  }) {
    const caseEntity = await this.requireCase(input.caseId, input.scope);
    const customerCode = requiredSegment(
      caseEntity.customerCode,
      "customer_code_required",
    );
    const caseNo = requiredSegment(caseEntity.caseNo, "case_number_required");
    const status = await this.fourLayerKnowledge.ensureAgentConnected({
      workspaceId: input.workspaceId,
      xpertId: input.xpertId,
      agentKey: input.agentKey,
      connectedKnowledgebaseIds: input.connectedKnowledgebaseIds,
      middlewareProviders: input.middlewareProviders,
    });
    if (status.connectionGuardReady === false) {
      throw new DomainRuleViolation("knowledge_guard_required", "Connect a BOM middleware with governed knowledge retrieval before creating Case folders");
    }
    const layerByKey = new Map(
      status.layers.map((layer) => [layer.key, layer]),
    );
    const documents = this.documentsApi();
    const layerFolders: CaseKnowledgeLayerFolders = {};
    const customerFolders: CustomerKnowledgeFolderEntity[] = [];
    const validationIssues: string[] = [];

    for (const layer of CASE_FOLDER_LAYERS) {
      try {
        const knowledgebase = layerByKey.get(layer);
        if (!knowledgebase?.knowledgebaseId || !knowledgebase.connected) {
          throw new DomainRuleViolation(
            "knowledge_layer_not_connected",
            `Knowledge layer '${layer}' must be initialized and connected before creating a Case scope`,
          );
        }
        const customerRoot = await ensureFolderPath(
          documents,
          knowledgebase.knowledgebaseId,
          ["customers", customerCode],
        );
        const sharedFolder = await ensureFolderPath(
          documents,
          knowledgebase.knowledgebaseId,
          ["customers", customerCode, "shared"],
        );
        const caseFolder = await ensureFolderPath(
          documents,
          knowledgebase.knowledgebaseId,
          ["customers", customerCode, "cases", caseNo],
        );
        layerFolders[layer] = caseFolder;
        const customerFolderRepository = this.dataSource.manager.getRepository(
          CustomerKnowledgeFolderEntity,
        );
        customerFolders.push(
          customerFolderRepository.create({
            ...scopedColumns(input.scope),
            customerCode,
            layer,
            folderKind: "root",
            knowledgebaseId: customerRoot.knowledgebaseId,
            folderId: customerRoot.folderId,
            folderPath: customerRoot.folderPath,
          }),
          customerFolderRepository.create({
            ...scopedColumns(input.scope),
            customerCode,
            layer,
            folderKind: "shared",
            knowledgebaseId: sharedFolder.knowledgebaseId,
            folderId: sharedFolder.folderId,
            folderPath: sharedFolder.folderPath,
          }),
        );
        if (layer === "source") {
          for (const [, folderName] of SOURCE_SUBFOLDERS) {
            await Promise.all([
              documents.createFolder({
                knowledgebaseId: caseFolder.knowledgebaseId,
                parentId: caseFolder.folderId,
                name: folderName,
              }),
              documents.createFolder({
                knowledgebaseId: sharedFolder.knowledgebaseId,
                parentId: sharedFolder.folderId,
                name: folderName,
              }),
            ]);
          }
        }
      } catch (error) {
        if (layer === "source") throw error;
        validationIssues.push(`unavailable_${layer}_folder: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return this.dataSource.transaction(async (manager) => {
      const customerRepository = manager.getRepository(
        CustomerKnowledgeFolderEntity,
      );
      for (const folder of customerFolders) {
        const existing = await customerRepository.findOne({
          where: scopedWhere<CustomerKnowledgeFolderEntity>(input.scope, {
            customerCode: folder.customerCode,
            layer: folder.layer,
            folderKind: folder.folderKind,
          }),
        });
        await customerRepository.save(
          customerRepository.create({
            ...(existing ?? scopedColumns(input.scope)),
            id: existing?.id,
            customerCode: folder.customerCode,
            layer: folder.layer,
            folderKind: folder.folderKind,
            knowledgebaseId: folder.knowledgebaseId,
            folderId: folder.folderId,
            folderPath: folder.folderPath,
          }),
        );
      }
      const repository = manager.getRepository(CaseKnowledgeScopeEntity);
      const existing = await repository.findOne({
        where: scopedWhere<CaseKnowledgeScopeEntity>(input.scope, {
          caseId: input.caseId,
        }),
      });
      return repository.save(
        repository.create({
          ...(existing ?? scopedColumns(input.scope)),
          id: existing?.id,
          caseId: input.caseId,
          customerCode,
          layerFolders: { ...existing?.layerFolders, ...layerFolders },
          status: "active",
          revision: (existing?.revision ?? 0) + 1,
          validationIssues,
          lastValidatedAt: new Date(),
        }),
      );
    });
  }

  async getCaseScope(caseId: string, scope: LifecycleScope) {
    return this.dataSource.manager
      .getRepository(CaseKnowledgeScopeEntity)
      .findOne({
        where: scopedWhere<CaseKnowledgeScopeEntity>(scope, { caseId }),
      });
  }

  async requireCaseScope(caseId: string, scope: LifecycleScope) {
    const entity = await this.getCaseScope(caseId, scope);
    if (!entity || entity.status !== "active") {
      throw new DomainRuleViolation(
        "case_knowledge_scope_required",
        "The Case knowledge folder scope must be initialized and active",
      );
    }
    return entity;
  }

  async listCaseScopes(
    scope: LifecycleScope,
    page: number,
    pageSize: number,
    search?: string,
    customerCode?: string,
    caseId?: string,
    availableCaseIds?: string[],
  ) {
    const caseRepository =
      this.dataSource.manager.getRepository(LifecycleCaseEntity);
    const scopeRepository = this.dataSource.manager.getRepository(
      CaseKnowledgeScopeEntity,
    );
    const normalizedSearch = search?.trim();
    const normalizedCustomerCode = customerCode?.trim();
    const caseFilter = {
      ...(normalizedCustomerCode ? { customerCode: normalizedCustomerCode } : {}),
      ...(availableCaseIds ? { id: In(caseId ? availableCaseIds.filter(id => id === caseId) : availableCaseIds) } : caseId ? { id: caseId } : {}),
    };
    const searchFields = normalizedCustomerCode
      ? (["caseNo", "title"] as const)
      : (["caseNo", "title", "customerCode"] as const);
    const where = normalizedSearch
      ? searchFields.map((field) =>
          scopedWhere<LifecycleCaseEntity>(scope, {
            ...caseFilter,
            [field]: ILike(`%${normalizedSearch}%`),
          }),
        )
      : scopedWhere<LifecycleCaseEntity>(scope, caseFilter);
    const [cases, total] = await caseRepository.findAndCount({
      where,
      order: { updatedAt: "DESC" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const scopeEntities = cases.length
      ? await scopeRepository.find({
          where: cases.map((item) =>
            scopedWhere<CaseKnowledgeScopeEntity>(scope, { caseId: item.id }),
          ),
        })
      : [];
    const scopeByCase = new Map(
      scopeEntities.map((item) => [item.caseId, item]),
    );
    const items = cases.map((item) => {
      const knowledgeScope = scopeByCase.get(item.id);
      return {
        id: item.id,
        caseNo: item.caseNo,
        title: item.title,
        customerCode: item.customerCode ?? null,
        status: knowledgeScope?.status ?? "not_initialized",
        caseRevision: item.revision,
        scopeRevision: knowledgeScope?.revision ?? null,
        layerFolders: knowledgeScope?.layerFolders ?? {},
        validationIssues: knowledgeScope?.validationIssues ?? [],
        updatedAt: item.updatedAt.toISOString(),
      };
    });
    return {
      key: "case_scopes",
      items,
      total,
      page,
      pageSize,
      customerCode: normalizedCustomerCode ?? null,
    };
  }

  /**
   * Returns the organization-scoped customer options that own at least one
   * lifecycle Case. Counts and latest activity are aggregated on the server so
   * the document-center iframe never has to fetch all Cases to build a filter.
   */
  async listCaseCustomers(scope: LifecycleScope, page = 1, pageSize = 20, search?: string) {
    const rows = await this.dataSource.manager
      .getRepository(LifecycleCaseEntity)
      .createQueryBuilder("lifecycleCase")
      .select("lifecycleCase.customerCode", "customerCode")
      .addSelect("COUNT(lifecycleCase.id)", "caseCount")
      .addSelect("MAX(lifecycleCase.updatedAt)", "updatedAt")
      .where(scopedWhere<LifecycleCaseEntity>(scope, {}))
      .andWhere("lifecycleCase.customerCode IS NOT NULL")
      .andWhere("TRIM(lifecycleCase.customerCode) <> ''")
      .andWhere("lifecycleCase.customerCode ILIKE :customerSearch", { customerSearch: `%${search?.trim() ?? ''}%` })
      .groupBy("lifecycleCase.customerCode")
      .orderBy("MAX(lifecycleCase.updatedAt)", "DESC")
      .addOrderBy("lifecycleCase.customerCode", "ASC")
      .offset((page - 1) * pageSize)
      .limit(pageSize + 1)
      .getRawMany<{
        customerCode: string;
        caseCount: string | number;
        updatedAt: string | Date;
      }>();
    return rows.map((row) => ({
      customerCode: row.customerCode,
      caseCount: Number(row.caseCount) || 0,
      updatedAt:
        row.updatedAt instanceof Date
          ? row.updatedAt.toISOString()
          : String(row.updatedAt),
    }));
  }

  async listCustomerFolders(scope: LifecycleScope) {
    const entities = await this.dataSource.manager
      .getRepository(CustomerKnowledgeFolderEntity)
      .find({
        where: scopedWhere<CustomerKnowledgeFolderEntity>(scope, {}),
        order: { customerCode: "ASC", layer: "ASC" },
      });
    return entities.map((entity) => ({
      id: entity.id,
      customerCode: entity.customerCode,
      layer: entity.layer,
      folderKind: entity.folderKind,
      knowledgebaseId: entity.knowledgebaseId,
      folderId: entity.folderId,
      folderPath: entity.folderPath,
      updatedAt: entity.updatedAt.toISOString(),
    }));
  }

  async validateCaseScope(caseId: string, scope: LifecycleScope) {
    const entity = await this.requireCaseScope(caseId, scope);
    const issues: string[] = [];
    for (const layer of CASE_FOLDER_LAYERS) {
      const folder = entity.layerFolders[layer];
      if (!folder) {
        issues.push(`missing_${layer}_folder`);
        continue;
      }
      const result = await this.documentsApi().getDocumentStatus({
        knowledgebaseId: folder.knowledgebaseId,
        documentIds: [folder.folderId],
      });
      const document = result.documents[0];
      if (!document || document.sourceType !== "folder") {
        issues.push(`invalid_${layer}_folder`);
        continue;
      }
      const actualPath = joinFolderPath(
        document.folderPath ?? "",
        document.name ?? "",
      );
      if (actualPath !== folder.folderPath)
        issues.push(`moved_${layer}_folder`);
      const sharedFolder = await this.findCustomerFolder(
        entity.customerCode,
        layer,
        "shared",
        scope,
      );
      if (!sharedFolder) {
        issues.push(`missing_${layer}_shared_folder`);
        continue;
      }
      const sharedResult = await this.documentsApi().getDocumentStatus({
        knowledgebaseId: sharedFolder.knowledgebaseId,
        documentIds: [sharedFolder.folderId],
      });
      const sharedDocument = sharedResult.documents[0];
      if (!sharedDocument || sharedDocument.sourceType !== "folder") {
        issues.push(`invalid_${layer}_shared_folder`);
        continue;
      }
      const actualSharedPath = joinFolderPath(
        sharedDocument.folderPath ?? "",
        sharedDocument.name ?? "",
      );
      if (actualSharedPath !== sharedFolder.folderPath)
        issues.push(`moved_${layer}_shared_folder`);
    }
    entity.validationIssues = issues;
    entity.status = issues.some(issue => /^(missing|invalid|moved)_source_/.test(issue)) ? "invalid" : "active";
    entity.lastValidatedAt = new Date();
    entity.revision += 1;
    await this.dataSource.manager
      .getRepository(CaseKnowledgeScopeEntity)
      .save(entity);
    return entity;
  }

  async listCaseDocuments(input: {
    caseId: string;
    scope: LifecycleScope;
    page?: number;
    pageSize?: number;
    search?: string;
  }) {
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const folder = requireLayerFolder(knowledgeScope.layerFolders, "source");
    const result = await this.documentsApi().listDocuments({
      knowledgebaseId: folder.knowledgebaseId,
      page: input.page,
      pageSize: input.pageSize,
      search: input.search,
      includeFolders: false,
      folderPath: folder.folderPath,
      folderMode: "descendants",
    });
    return { knowledgebaseId: folder.knowledgebaseId, folder, ...result };
  }

  async listCustomerSharedDocuments(input: {
    caseId: string;
    scope: LifecycleScope;
    page?: number;
    pageSize?: number;
    search?: string;
  }) {
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const folder = await this.requireCustomerFolder(
      knowledgeScope.customerCode,
      "source",
      "shared",
      input.scope,
    );
    const result = await this.documentsApi().listDocuments({
      knowledgebaseId: folder.knowledgebaseId,
      page: input.page,
      pageSize: input.pageSize,
      search: input.search,
      includeFolders: false,
      folderPath: folder.folderPath,
      folderMode: "descendants",
    });
    return { knowledgebaseId: folder.knowledgebaseId, folder, ...result };
  }

  /**
   * Lists effective Case documents after applying the selected business scope
   * and leaf-folder filter on the server. When both roots are selected, each
   * root contributes enough newest records for deterministic merged pagination;
   * navigation counts are calculated independently from the current page.
   */
  async listEffectiveSourceDocuments(input: {
    caseId: string;
    scope: LifecycleScope;
    page?: number;
    pageSize?: number;
    search?: string;
    projectOnly?: boolean;
    targetScope?: SourceDocumentScopeFilter;
    sourceType?: EvidenceSourceType;
  }) {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.max(1, Math.min(50, input.pageSize ?? 20));
    const take = page * pageSize;
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const caseFolder = requireLayerFolder(
      knowledgeScope.layerFolders,
      "source",
    );
    const sharedFolder = await this.requireCustomerFolder(
      knowledgeScope.customerCode,
      "source",
      "shared",
      input.scope,
    );
    const documents = this.documentsApi();
    const targetScope = input.projectOnly ? "case_specific" : input.targetScope;
    const linkedDocuments = targetScope === "customer_shared"
      ? []
      : await this.getLinkedSourceDocuments(
          input.caseId,
          caseFolder.knowledgebaseId,
          input.scope,
        );
    // Visitors may inspect linked records, never enumerate the knowledgebase or customer folders.
    if (input.projectOnly) {
      const search = input.search?.trim().toLowerCase();
      const linked = linkedDocuments.filter((document) =>
        !search || document.name?.toLowerCase().includes(search),
      );
      const folders = { case_specific: emptySourceTypeCounts(), customer_shared: emptySourceTypeCounts() };
      for (const document of linked) {
        const type = sourceTypeFromFolderPath(document.folderPath);
        if (type) folders.case_specific[type]++;
      }
      const matches = linked
        .filter((document) => !input.sourceType || sourceTypeFromFolderPath(document.folderPath) === input.sourceType)
        .sort((left, right) => timestamp(right.updatedAt) - timestamp(left.updatedAt));
      return {
        knowledgebaseId: caseFolder.knowledgebaseId, caseFolder, sharedFolder,
        documents: matches.slice(take - pageSize, take), total: matches.length, page, pageSize,
        counts: { total: linked.length, scopes: { case_specific: linked.length, customer_shared: 0 }, folders },
      };
    }
    const requestedFolders = [
      ...(targetScope === "customer_shared" ? [] : [caseFolder]),
      ...(targetScope === "case_specific" ? [] : [sharedFolder]),
    ].map((folder) =>
      input.sourceType
        ? {
            ...folder,
            folderPath: joinFolderPath(
              folder.folderPath,
              sourceFolderName(input.sourceType),
            ),
          }
        : folder,
    );
    const [results, counts] = await Promise.all([
      Promise.all(
        requestedFolders.map((folder) =>
          listFolderDocuments(documents, folder, input.search, take),
        ),
      ),
      countEffectiveSourceDocuments(
        documents,
        caseFolder,
        sharedFolder,
        input.search,
        input.projectOnly,
      ),
    ]);
    const merged = [
      ...new Map(
        [...results.flatMap((result) => result.documents), ...linkedDocuments]
          .filter((document) => !input.sourceType || sourceTypeFromFolderPath(document.folderPath) === input.sourceType)
          .map((document) => [document.id, document]),
      ).values(),
    ].sort((left, right) => timestamp(right.updatedAt) - timestamp(left.updatedAt));
    const offset = (page - 1) * pageSize;
    return {
      knowledgebaseId: caseFolder.knowledgebaseId,
      caseFolder,
      sharedFolder,
      documents: merged.slice(offset, offset + pageSize),
      total: merged.length,
      counts,
      page,
      pageSize,
    };
  }

  /**
   * Builds the server-owned retrieval allow-list for the current Case. The
   * manifest deliberately covers both the Case folder and the customer's
   * shared folder, while excluding disabled documents from retrieval.
   */
  async getEffectiveSourceManifest(input: {
    caseId: string;
    scope: LifecycleScope;
    maxDocuments?: number;
  }) {
    const maxDocuments = Math.max(1, Math.min(1000, input.maxDocuments ?? 500));
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const caseFolder = requireLayerFolder(
      knowledgeScope.layerFolders,
      "source",
    );
    const sharedFolder = await this.requireCustomerFolder(
      knowledgeScope.customerCode,
      "source",
      "shared",
      input.scope,
    );
    const documents = this.documentsApi();
    const [caseResult, sharedResult, linkedDocuments] = await Promise.all([
      listFolderDocuments(documents, caseFolder, undefined, maxDocuments),
      listFolderDocuments(documents, sharedFolder, undefined, maxDocuments),
      this.getLinkedSourceDocuments(
        input.caseId,
        caseFolder.knowledgebaseId,
        input.scope,
      ),
    ]);
    const projected = [
      ...new Map([
        ...caseResult.documents.map((document) => [document.id, {
          document,
          origin: "case_specific" as const,
        }] as const),
        ...sharedResult.documents.map((document) => [document.id, {
          document,
          origin: "customer_shared" as const,
        }] as const),
        ...linkedDocuments.map((document) => [document.id, {
          document,
          origin: isFolderUnder(document.folderPath, sharedFolder.folderPath)
            ? "customer_shared" as const
            : "case_specific" as const,
        }] as const),
      ]).values(),
    ];
    const enabled = projected.filter(
      ({ document }) => document.disabled !== true,
    );
    const manifestDocuments = enabled
      .slice(0, maxDocuments)
      .map(({ document, origin }) => {
        const reference = toKnowledgeDocumentReference(
          document,
          document.knowledgebaseId ?? caseFolder.knowledgebaseId,
        );
        return {
          origin,
          knowledgebaseId: reference.knowledgebaseId,
          knowledgeDocumentId: reference.knowledgeDocumentId,
          name: reference.name,
          folderPath: document.folderPath ?? null,
          status: reference.status,
          platformStatus: reference.platformStatus,
          chunkCount: reference.chunkCount,
          snapshotRevision: reference.snapshotRevision,
          processorType: reference.processorType,
        } satisfies EffectiveSourceManifestDocument;
      });
    const totalDocuments = Math.max(
      projected.length,
      caseResult.total + sharedResult.total,
    );
    const enabledDocumentCount =
      enabled.length + Math.max(0, totalDocuments - projected.length);
    return {
      knowledgebaseIds: [
        ...new Set([caseFolder.knowledgebaseId, sharedFolder.knowledgebaseId]),
      ],
      folders: {
        caseSpecific: caseFolder,
        customerShared: sharedFolder,
      },
      documents: manifestDocuments,
      totalDocuments,
      enabledDocumentCount,
      excludedDisabledCount: projected.filter(
        ({ document }) => document.disabled === true,
      ).length,
      complete: totalDocuments <= maxDocuments,
      limit: maxDocuments,
    };
  }

  async requireSourceDocumentReference(input: {
    projectOnly?: boolean;
    caseId: string;
    knowledgebaseId?: string;
    knowledgeDocumentId: string;
    scope: LifecycleScope;
  }) {
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const caseFolder = requireLayerFolder(
      knowledgeScope.layerFolders,
      "source",
    );
    const sharedFolder = await this.requireCustomerFolder(
      knowledgeScope.customerCode,
      "source",
      "shared",
      input.scope,
    );
    if (input.knowledgebaseId && input.knowledgebaseId !== caseFolder.knowledgebaseId) {
      throw new DomainRuleViolation(
        "case_document_out_of_scope",
        "Document is outside the Case Source KB boundary",
      );
    }
    const findLink = () => this.dataSource.manager
      .getRepository(LifecycleSourceDocumentEntity)
      .findOne({
        where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, {
          caseId: input.caseId,
          knowledgebaseId: caseFolder.knowledgebaseId,
          knowledgeDocumentId: input.knowledgeDocumentId,
        }),
      });
    if (input.projectOnly && !(await findLink())) {
      throw new DomainRuleViolation("case_document_out_of_scope", "Document is not linked to this Case");
    }
    const result = await this.documentsApi().getDocumentStatus({
      knowledgebaseId: caseFolder.knowledgebaseId,
      documentIds: [input.knowledgeDocumentId],
    });
    const document = result.documents.find((item) => item.id === input.knowledgeDocumentId);
    const caseScoped =
      document && isFolderUnder(document.folderPath, caseFolder.folderPath);
    const customerShared =
      document && isFolderUnder(document.folderPath, sharedFolder.folderPath);
    const governedLinkedSource = input.projectOnly || (document && !caseScoped && !customerShared && await findLink());
    if (!document || (!caseScoped && !(customerShared && !input.projectOnly) && !governedLinkedSource)) {
      throw new DomainRuleViolation(
        "case_document_out_of_scope",
        "Document is not contained by the customer shared or current Case source folder, and is not a governed handoff source",
      );
    }
    return {
      ...toKnowledgeDocumentReference(document, caseFolder.knowledgebaseId),
      folderId:
        document.parentId ??
        (customerShared ? sharedFolder.folderId : caseFolder.folderId),
      folderPathSnapshot:
        document.folderPath ??
        (customerShared ? sharedFolder.folderPath : caseFolder.folderPath),
    };
  }

  /**
   * Resolves a plugin-owned lifecycle Source UUID to its governed platform
   * knowledge document. This keeps Agent contracts on stable Case artifact IDs
   * instead of exposing knowledgebase implementation identifiers.
   */
  async requireLifecycleSourceDocumentReference(input: {
    caseId: string;
    sourceDocumentId: string;
    scope: LifecycleScope;
  }) {
    const source = await this.dataSource.manager
      .getRepository(LifecycleSourceDocumentEntity)
      .findOne({
        where: scopedWhere<LifecycleSourceDocumentEntity>(input.scope, {
          id: input.sourceDocumentId,
          caseId: input.caseId,
        }),
      });
    if (!source) {
      throw new DomainRuleViolation(
        "case_document_out_of_scope",
        "The lifecycle Source document is outside the current Case boundary",
      );
    }
    if (
      !source.knowledgeDocumentId ||
      !["recognized", "reviewed"].includes(source.status)
    ) {
      throw new DomainRuleViolation(
        "case_document_not_searchable",
        "The lifecycle Source document has not completed governed knowledge processing",
      );
    }
    return this.requireSourceDocumentReference({
      caseId: input.caseId,
      knowledgebaseId: source.knowledgebaseId,
      knowledgeDocumentId: source.knowledgeDocumentId,
      scope: input.scope,
    });
  }

  async uploadSourceDocument(input: {
    caseId: string;
    targetScope: SourceDocumentTargetScope;
    sourceType: EvidenceSourceType;
    processor: CaseDocumentProcessor;
    /** Server-resolved parser contract from the scoped Knowledge runtime capability. */
    documentProcessing?: { processor: string; parserConfig: JsonObject };
    spreadsheetMode?: CaseSpreadsheetMode;
    transformerIntegration?: string;
    file: KnowledgebaseDocumentFile;
    scope: LifecycleScope;
  }) {
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    if (!input.documentProcessing && input.processor !== "default") {
      await this.ocrIntegrations.requireBaiduOcrConnection(
        input.transformerIntegration,
      );
    }
    const caseEntity = await this.requireCase(input.caseId, input.scope);
    const sourceFolder =
      input.targetScope === "customer_shared"
        ? await this.requireCustomerFolder(
            knowledgeScope.customerCode,
            "source",
            "shared",
            input.scope,
          )
        : requireLayerFolder(knowledgeScope.layerFolders, "source");
    const categoryFolderName = sourceFolderName(input.sourceType);
    const categoryFolder = await this.documentsApi().createFolder({
      knowledgebaseId: sourceFolder.knowledgebaseId,
      parentId: sourceFolder.folderId,
      name: categoryFolderName,
    });
    const uploaded = await this.documentsApi().uploadFile({
      knowledgebaseId: sourceFolder.knowledgebaseId,
      parentId: categoryFolder.folder.id,
      file: input.file,
    });
    const metadata: JsonObject = {
      bom_layer: "source",
      customer_code: knowledgeScope.customerCode,
      applicability_scope: input.targetScope,
      document_type: input.sourceType,
      processor_provider: input.documentProcessing?.processor ?? input.processor,
      ...(input.processor === "default" && input.spreadsheetMode
        ? { spreadsheet_mode: input.spreadsheetMode }
        : {}),
      ...(input.targetScope === "case_specific"
        ? { case_no: caseEntity.caseNo }
        : {}),
    };
    const created = await this.documentsApi().createDocuments({
      knowledgebaseId: sourceFolder.knowledgebaseId,
      documents: [
        {
          name: uploaded.name,
          filePath: uploaded.filePath,
          fileUrl: uploaded.fileUrl,
          mimeType: uploaded.mimeType ?? input.file.mimetype,
          size: uploaded.size ?? input.file.size,
          parentId: categoryFolder.folder.id,
          parserConfig: input.documentProcessing?.parserConfig ?? buildCaseDocumentParserConfig(
            input.processor,
            input.transformerIntegration,
            input.spreadsheetMode,
          ),
          metadata,
        },
      ],
      process: true,
    });
    const document = created.documents[0];
    if (!document)
      throw new DomainRuleViolation(
        "document_create_failed",
        "KnowledgeDocument was not created",
      );
    return {
      knowledgebaseId: sourceFolder.knowledgebaseId,
      caseFolder: sourceFolder,
      categoryFolder: folderReference(
        categoryFolder.folder,
        sourceFolder.knowledgebaseId,
        categoryFolderName,
      ),
      document,
      processingStarted: created.processingStarted === true,
    };
  }

  async uploadCaseDocument(
    input: Omit<
      Parameters<CaseKnowledgeScopeService["uploadSourceDocument"]>[0],
      "targetScope"
    >,
  ) {
    return this.uploadSourceDocument({
      ...input,
      targetScope: "case_specific",
    });
  }

  async moveDocumentToScope(input: {
    caseId: string;
    targetScope: SourceDocumentTargetScope;
    documentId: string;
    sourceType: EvidenceSourceType;
    expectedVersion?: number;
    scope: LifecycleScope;
  }) {
    const knowledgeScope = await this.requireCaseScope(
      input.caseId,
      input.scope,
    );
    const sourceFolder =
      input.targetScope === "customer_shared"
        ? await this.requireCustomerFolder(
            knowledgeScope.customerCode,
            "source",
            "shared",
            input.scope,
          )
        : requireLayerFolder(knowledgeScope.layerFolders, "source");
    const categoryFolder = await this.documentsApi().createFolder({
      knowledgebaseId: sourceFolder.knowledgebaseId,
      parentId: sourceFolder.folderId,
      name: sourceFolderName(input.sourceType),
    });
    return this.documentsApi().moveDocument({
      knowledgebaseId: sourceFolder.knowledgebaseId,
      documentId: input.documentId,
      parentId: categoryFolder.folder.id,
      expectedVersion: input.expectedVersion,
    });
  }

  async moveDocumentToCase(
    input: Omit<
      Parameters<CaseKnowledgeScopeService["moveDocumentToScope"]>[0],
      "targetScope"
    >,
  ) {
    return this.moveDocumentToScope({ ...input, targetScope: "case_specific" });
  }

  async caseKnowledgeFolders(caseId: string, scope: LifecycleScope) {
    const knowledgeScope = await this.requireCaseScope(caseId, scope);
    return Object.fromEntries(
      CASE_FOLDER_LAYERS.map((layer) => [
        layer,
        requireLayerFolder(knowledgeScope.layerFolders, layer).folderPath,
      ]),
    ) as Record<FourLayerKnowledgeKey, string>;
  }

  async knowledgeFoldersForRetrieval(caseId: string, scope: LifecycleScope) {
    const knowledgeScope = await this.requireCaseScope(caseId, scope);
    const customerSharedKnowledgeFolders = Object.fromEntries(
      await Promise.all(
        CASE_FOLDER_LAYERS.map(async (layer) => [
          layer,
          (
            await this.requireCustomerFolder(
              knowledgeScope.customerCode,
              layer,
              "shared",
              scope,
            )
          ).folderPath,
        ]),
      ),
    ) as Record<FourLayerKnowledgeKey, string>;
    return {
      caseKnowledgeFolders: Object.fromEntries(
        CASE_FOLDER_LAYERS.map((layer) => [
          layer,
          requireLayerFolder(knowledgeScope.layerFolders, layer).folderPath,
        ]),
      ) as Record<FourLayerKnowledgeKey, string>,
      customerSharedKnowledgeFolders,
    };
  }

  private async requireCase(caseId: string, scope: LifecycleScope) {
    const entity = await this.dataSource.manager
      .getRepository(LifecycleCaseEntity)
      .findOne({
        where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }),
      });
    if (!entity)
      throw new DomainRuleViolation(
        "case_not_found",
        `Lifecycle case '${caseId}' was not found`,
      );
    return entity;
  }

  private async findCustomerFolder(
    customerCode: string,
    layer: FourLayerKnowledgeKey,
    folderKind: CustomerKnowledgeFolderEntity["folderKind"],
    scope: LifecycleScope,
  ) {
    return this.dataSource.manager
      .getRepository(CustomerKnowledgeFolderEntity)
      .findOne({
        where: scopedWhere<CustomerKnowledgeFolderEntity>(scope, {
          customerCode,
          layer,
          folderKind,
        }),
      });
  }

  private async requireCustomerFolder(
    customerCode: string,
    layer: FourLayerKnowledgeKey,
    folderKind: CustomerKnowledgeFolderEntity["folderKind"],
    scope: LifecycleScope,
  ): Promise<KnowledgeFolderReference> {
    const folder = await this.findCustomerFolder(
      customerCode,
      layer,
      folderKind,
      scope,
    );
    if (!folder) {
      throw new DomainRuleViolation(
        "customer_knowledge_folder_required",
        `Customer ${folderKind} folder for layer '${layer}' must be initialized`,
      );
    }
    return {
      knowledgebaseId: folder.knowledgebaseId,
      folderId: folder.folderId,
      folderPath: folder.folderPath,
    };
  }

  private async getLinkedSourceDocuments(
    caseId: string,
    knowledgebaseId: string,
    scope: LifecycleScope,
  ): Promise<KnowledgebaseDocumentRecord[]> {
    const linkedSources = await this.dataSource.manager
      .getRepository(LifecycleSourceDocumentEntity)
      .find({
        where: scopedWhere<LifecycleSourceDocumentEntity>(scope, {
          caseId,
          knowledgebaseId,
        }),
      });
    const documentIds = [
      ...new Set(
        linkedSources.flatMap((source) =>
          source.knowledgeDocumentId ? [source.knowledgeDocumentId] : [],
        ),
      ),
    ];
    if (!documentIds.length) return [];
    const result = await this.documentsApi().getDocumentStatus({
      knowledgebaseId,
      documentIds,
    });
    const linked = new Set(documentIds);
    return result.documents.filter((item) => linked.has(item.id));
  }

  private documentsApi() {
    return this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability);
  }
}

async function ensureFolderPath(
  api: KnowledgebaseDocumentsApi,
  knowledgebaseId: string,
  segments: string[],
): Promise<KnowledgeFolderReference> {
  let parentId: string | null = null;
  let folderPath = "";
  for (const rawSegment of segments) {
    const name = requiredSegment(rawSegment, "invalid_folder_segment");
    const result = await api.createFolder({ knowledgebaseId, parentId, name });
    parentId = result.folder.id;
    folderPath = joinFolderPath(folderPath, name);
  }
  if (!parentId)
    throw new DomainRuleViolation(
      "folder_path_empty",
      "Folder path cannot be empty",
    );
  const verified = await api.getDocumentStatus({ knowledgebaseId, documentIds: [parentId] });
  const folder = verified.documents.find(document => document.id === parentId);
  if (!folder || folder.sourceType !== "folder" || joinFolderPath(folder.folderPath ?? "", folder.name ?? "") !== folderPath) {
    throw new DomainRuleViolation("case_folder_validation_failed", `Knowledge folder '${folderPath}' could not be verified`);
  }
  return { knowledgebaseId, folderId: parentId, folderPath };
}

function folderReference(
  folder: KnowledgebaseDocumentRecord,
  knowledgebaseId: string,
  fallbackName: string,
): KnowledgeFolderReference {
  return {
    knowledgebaseId,
    folderId: folder.id,
    folderPath: joinFolderPath(
      folder.folderPath ?? "",
      folder.name ?? fallbackName,
    ),
  };
}

function requireLayerFolder(
  layerFolders: CaseKnowledgeLayerFolders,
  layer: FourLayerKnowledgeKey,
) {
  const folder = layerFolders[layer];
  if (!folder)
    throw new DomainRuleViolation(
      "case_layer_folder_missing",
      `Case ${layer} folder is missing`,
    );
  return folder;
}

function requiredSegment(value: string | null | undefined, errorCode: string) {
  const segment = value?.trim();
  if (!segment)
    throw new DomainRuleViolation(
      errorCode,
      "A non-empty folder segment is required",
    );
  if (segment === "." || segment === ".." || /[\\/]/.test(segment)) {
    throw new DomainRuleViolation(
      errorCode,
      `Invalid folder segment '${segment}'`,
    );
  }
  return segment.slice(0, 120);
}

function joinFolderPath(...parts: string[]) {
  return parts
    .join("/")
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean)
    .join("/");
}

function isFolderUnder(value: string | null | undefined, boundary: string) {
  const folderPath = joinFolderPath(value ?? "");
  const root = joinFolderPath(boundary);
  return folderPath === root || folderPath.startsWith(`${root}/`);
}

async function listFolderDocuments(
  api: KnowledgebaseDocumentsApi,
  folder: KnowledgeFolderReference,
  search: string | undefined,
  take: number,
) {
  const documents: KnowledgebaseDocumentRecord[] = [];
  let page = 1;
  let total = 0;
  do {
    const result = await api.listDocuments({
      knowledgebaseId: folder.knowledgebaseId,
      page,
      pageSize: Math.min(100, Math.max(1, take - documents.length)),
      search,
      includeFolders: false,
      folderPath: folder.folderPath,
      folderMode: "descendants",
    });
    documents.push(...result.documents);
    total = result.total;
    page += 1;
  } while (documents.length < Math.min(take, total));
  return { documents, total };
}

/**
 * Builds exact navigation facets using the same descendant-folder and search
 * semantics as the document query. Each request fetches one row because only
 * the backend-provided total is needed, avoiding full document materialization.
 */
async function countEffectiveSourceDocuments(
  api: KnowledgebaseDocumentsApi,
  caseFolder: KnowledgeFolderReference,
  sharedFolder: KnowledgeFolderReference,
  search?: string,
  projectOnly = false,
): Promise<EffectiveSourceDocumentCounts> {
  const scopeFolders = {
    case_specific: caseFolder,
    customer_shared: sharedFolder,
  } satisfies Record<SourceDocumentTargetScope, KnowledgeFolderReference>;
  const scopes: SourceDocumentTargetScope[] = projectOnly
    ? ["case_specific"]
    : (Object.keys(scopeFolders) as SourceDocumentTargetScope[]);
  const [scopeEntries, folderEntries] = await Promise.all([
    Promise.all(
      scopes.map(async (targetScope) => [
        targetScope,
        await countFolderDocuments(api, scopeFolders[targetScope], search),
      ] as const),
    ),
    Promise.all(
      scopes.flatMap((targetScope) =>
        SOURCE_SUBFOLDERS.map(async ([sourceType, folderName]) => [
          targetScope,
          sourceType,
          await countFolderDocuments(
            api,
            {
              ...scopeFolders[targetScope],
              folderPath: joinFolderPath(
                scopeFolders[targetScope].folderPath,
                folderName,
              ),
            },
            search,
          ),
        ] as const),
      ),
    ),
  ]);
  const scopeCounts = { customer_shared: 0, ...Object.fromEntries(scopeEntries) } as Record<
    SourceDocumentTargetScope,
    number
  >;
  const folders = {
    case_specific: emptySourceTypeCounts(),
    customer_shared: emptySourceTypeCounts(),
  } satisfies EffectiveSourceDocumentCounts["folders"];
  for (const [targetScope, sourceType, total] of folderEntries) {
    folders[targetScope][sourceType] = total;
  }
  return {
    total: scopeCounts.case_specific + scopeCounts.customer_shared,
    scopes: scopeCounts,
    folders,
  };
}

async function countFolderDocuments(
  api: KnowledgebaseDocumentsApi,
  folder: KnowledgeFolderReference,
  search?: string,
) {
  const result = await api.listDocuments({
    knowledgebaseId: folder.knowledgebaseId,
    page: 1,
    pageSize: 1,
    search,
    includeFolders: false,
    folderPath: folder.folderPath,
    folderMode: "descendants",
  });
  return result.total;
}

function emptySourceTypeCounts(): Record<EvidenceSourceType, number> {
  return Object.fromEntries(
    SOURCE_SUBFOLDERS.map(([sourceType]) => [sourceType, 0]),
  ) as Record<EvidenceSourceType, number>;
}

function timestamp(value: string | undefined) {
  const parsed = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : 0;
}

function sourceFolderName(sourceType: EvidenceSourceType) {
  return (
    SOURCE_SUBFOLDERS.find(([type]) => type === sourceType)?.[1] ??
    "99-其他资料"
  );
}

export function buildCaseDocumentParserConfig(
  processor: CaseDocumentProcessor,
  transformerIntegration?: string,
  spreadsheetMode?: CaseSpreadsheetMode,
): JsonObject {
  const chunkingConfig: JsonObject = {
    textSplitterType: "recursive-character",
    textSplitter: {
      chunkSize: 5000,
      chunkOverlap: 500,
    },
  };
  if (processor === "baidu-paddleocr-vl") {
    return {
      ...chunkingConfig,
      transformerType: processor,
      ...(transformerIntegration ? { transformerIntegration } : {}),
      transformer: {
        recognizeSeal: true,
        returnSpanBoxes: true,
        preserveRawOutput: true,
      },
    };
  }
  if (processor === "baidu-unlimited-ocr") {
    return {
      ...chunkingConfig,
      transformerType: processor,
      ...(transformerIntegration ? { transformerIntegration } : {}),
    };
  }
  if (spreadsheetMode === "form_document" || spreadsheetMode === "per_sheet") {
    return {
      ...chunkingConfig,
      transformerType: "default",
      spreadsheet: {
        interpretation: "form_document",
        contextUnit: spreadsheetMode === "form_document" ? "workbook" : "sheet",
        oversizePolicy: "sheet",
        maxChunkTokens: 5000,
        includeSheets: ["*"],
        includeHiddenSheets: false,
        preserveMergedCells: true,
        emitCellAnchors: true,
        outputFormat: "anchored_markdown",
      },
    };
  }
  if (spreadsheetMode === "records") {
    return {
      ...chunkingConfig,
      transformerType: "default",
      spreadsheet: {
        interpretation: "records",
        contextUnit: "row",
        includeSheets: ["*"],
        includeHiddenSheets: false,
      },
    };
  }
  return {
    ...chunkingConfig,
    transformerType: "default",
  };
}

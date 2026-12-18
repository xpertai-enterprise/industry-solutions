import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  IPluginConfigResolver,
  PLUGIN_CONFIG_RESOLVER_TOKEN,
} from '@xpert-ai/plugin-sdk';
import {
  BomDocumentIntakePluginConfig,
  resolveBomDocumentIntakePluginConfig,
} from '../bom-document-intake.config';
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME } from '../constants';
import {
  dataXpertRequestHeaders,
  resolveDataXpertAccessToken,
} from '../data-xpert-request-headers';
import {
  BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
  BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
  BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
} from './quick-quotation-ontology.manifest';
import { buildQuickQuotationOntologyDefinitionDraft } from './quick-quotation-ontology-definition';
import type {
  BomOntologyDefinitionStatus,
  BomOntologyDefinitionSyncResult,
  BomOntologyPublishRequest,
  BomOntologyPublishResponse,
  BomOntologyReferencedPublishRequest,
  BomOntologyResolvedDefinitionReference,
} from './quick-quotation-ontology.types';
import type { QuickQuotationScope } from './quick-quotation.types';

const RESOURCE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const DEFINITION_NAME = '统一 BOM 快速报价本体';
const DEFINITION_DESCRIPTION =
  'BOM 插件统一维护的快速报价抽象语义定义。项目实例按项目子图增量发布到同一组织级数据集，权威业务数据与大体量证据保留在 BOM 插件中。';

interface OntologyDefinitionCounts {
  entityTypes: number;
  relationTypes: number;
  actionTypes: number;
  instances: number;
  relations: number;
}

interface OntologyDefinitionSummary {
  id: string;
  resourceId: string;
  name: string;
  description?: string | null;
  draftRevision: number;
  publishedRevision?: number | null;
  currentVersionNo: number;
  currentSnapshotId?: string | null;
  counts: OntologyDefinitionCounts;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string | null;
}

interface OntologyDefinitionListResponse {
  items: OntologyDefinitionSummary[];
}

interface OntologyDefinitionDetail extends OntologyDefinitionSummary {
  draft: ReturnType<typeof buildQuickQuotationOntologyDefinitionDraft>;
}

interface OntologyDefinitionVersionSummary {
  id: string;
  versionNo: number;
  semanticVersion: string;
  status: 'publishing' | 'published' | 'failed';
  sourceRevision: number;
  snapshotId?: string | null;
  graphVersion?: string | null;
  ontologyId?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  publishedAt?: string | null;
}

interface OntologyDefinitionVersionListResponse {
  items: OntologyDefinitionVersionSummary[];
}

interface OntologyValidationResponse {
  revision: number;
  valid: boolean;
  counts: OntologyDefinitionCounts;
  issues: Array<{
    code: string;
    severity: 'error' | 'warning';
    path: string;
    message: string;
  }>;
}

interface OntologyDefinitionPublishResponse {
  definition: OntologyDefinitionDetail;
  version: OntologyDefinitionVersionSummary;
  snapshot: {
    resourceId: string;
    snapshotId: string;
    graphVersion: string;
    ontologyId: string;
    counts: OntologyDefinitionCounts & { triples: number };
  };
}

@Injectable()
export class QuickQuotationOntologyClient {
  constructor(
    @Optional()
    @Inject(PLUGIN_CONFIG_RESOLVER_TOKEN)
    private readonly pluginConfigResolver?: IPluginConfigResolver,
  ) {}

  isConfigured(): boolean {
    return Boolean(this.resolveApiBase());
  }

  async getDefinitionStatus(
    scope: QuickQuotationScope,
  ): Promise<BomOntologyDefinitionStatus> {
    const config = this.resolveConfig(scope);
    const apiBase = this.resolveApiBase(config);
    if (!apiBase) return this.unconfiguredStatus();
    return this.withApiSession(scope, config, async ({ headers, signal }) =>
      this.getDefinitionStatusWithSession(apiBase, headers, signal),
    );
  }

  async syncDefinition(
    scope: QuickQuotationScope,
    options: { confirmOverwrite: boolean },
  ): Promise<BomOntologyDefinitionSyncResult> {
    const config = this.resolveConfig(scope);
    const apiBase = this.resolveApiBase(config);
    if (!apiBase) {
      throw new Error('data-xpert API base URL is not configured');
    }

    return this.withApiSession(scope, config, async ({ headers, signal }) => {
      const resolved = await this.tryResolveDefinitionReference(
        apiBase,
        headers,
        signal,
      );
      if (resolved) {
        return {
          changed: false,
          operation: 'already_current',
          status: this.currentStatusFromReference(resolved),
          definitionId: resolved.definitionId,
          versionNo: resolved.versionNo,
          semanticVersion: resolved.semanticVersion,
          snapshotId: '',
          graphVersion: '',
          ontologyId: '',
        };
      }

      const existing = await this.findDefinition(apiBase, headers, signal);
      if (existing && !options.confirmOverwrite) {
        throw new Error(
          'BOM ontology definition already exists. Confirm overwrite before replacing its current draft.',
        );
      }
      if (existing) {
        const versions = await this.listDefinitionVersions(
          apiBase,
          headers,
          signal,
          existing.id,
        );
        const duplicate = versions.items.find(
          (version) =>
            version.semanticVersion ===
            BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
        );
        if (duplicate) {
          throw new Error(
            `BOM ontology semantic version ${duplicate.semanticVersion} already exists with status '${duplicate.status}'. Publish a new template version before retrying.`,
          );
        }
      }

      const definition =
        existing ??
        (await this.requestJson<OntologyDefinitionDetail>(
          `${apiBase}/uose/ontology-definitions`,
          {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify({
              resourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
              name: DEFINITION_NAME,
              description: DEFINITION_DESCRIPTION,
              templateKey: 'blank',
            }),
          },
          'create BOM ontology definition',
        ));

      const updated = await this.requestJson<OntologyDefinitionDetail>(
        `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/draft`,
        {
          method: 'PUT',
          headers,
          signal,
          body: JSON.stringify({
            expectedRevision: definition.draftRevision,
            name: DEFINITION_NAME,
            description: DEFINITION_DESCRIPTION,
            draft: buildQuickQuotationOntologyDefinitionDraft(),
          }),
        },
        'update BOM ontology definition draft',
      );
      const validation = await this.requestJson<OntologyValidationResponse>(
        `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/validate`,
        { method: 'POST', headers, signal },
        'validate BOM ontology definition',
      );
      if (!validation.valid) {
        const errors = validation.issues
          .filter((issue) => issue.severity === 'error')
          .slice(0, 3)
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join('; ');
        throw new Error(
          `BOM ontology definition validation failed${errors ? `: ${errors}` : ''}`,
        );
      }

      const published =
        await this.requestJson<OntologyDefinitionPublishResponse>(
          `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definition.id)}/publish`,
          {
            method: 'POST',
            headers,
            signal,
            body: JSON.stringify({
              expectedRevision: updated.draftRevision,
              semanticVersion:
                BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
              releaseNotes: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.notes,
            }),
          },
          'publish BOM ontology definition',
        );
      const status = this.statusFromDefinition(
        published.definition,
        published.version,
        'current',
      );
      return {
        changed: true,
        operation: existing ? 'updated_and_published' : 'created_and_published',
        status,
        definitionId: published.definition.id,
        versionNo: published.version.versionNo,
        semanticVersion: published.version.semanticVersion,
        snapshotId: published.snapshot.snapshotId,
        graphVersion: published.snapshot.graphVersion,
        ontologyId: published.snapshot.ontologyId,
      };
    });
  }

  async publish(
    scope: QuickQuotationScope,
    resourceId: string,
    partitionKey: string,
    payload: BomOntologyPublishRequest,
  ): Promise<BomOntologyPublishResponse> {
    const normalizedResourceId = resourceId.trim();
    const normalizedPartitionKey = partitionKey.trim();
    if (!RESOURCE_ID_PATTERN.test(normalizedResourceId)) {
      throw new Error(
        'Ontology resourceId must start with a letter or number and use only letters, numbers, dots, underscores, or hyphens',
      );
    }
    if (!normalizedPartitionKey) {
      throw new Error('Ontology partitionKey is required');
    }
    const config = this.resolveConfig(scope);
    const apiBase = this.resolveApiBase(config);
    if (!apiBase) {
      throw new Error('data-xpert API base URL is not configured');
    }
    return this.withApiSession(scope, config, async ({ headers, signal }) => {
      const definition = await this.resolveDefinitionReference(
        apiBase,
        headers,
        signal,
      );
      const { manifest: _manifest, ...instanceProjection } = payload;
      const publishRequest: BomOntologyReferencedPublishRequest = {
        ...instanceProjection,
        definitionRef: {
          definitionId: definition.definitionId,
          semanticVersion: definition.semanticVersion,
        },
      };
      const response = await fetch(
        `${apiBase}/uose/business-ontology/resources/${encodeURIComponent(normalizedResourceId)}/partitions/${encodeURIComponent(normalizedPartitionKey)}/publish`,
        {
          method: 'POST',
          headers,
          signal,
          body: JSON.stringify(publishRequest),
        },
      );
      if (!response.ok) {
        const detail = await safeResponseText(response);
        throw new Error(
          `data-xpert ontology publish failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
        );
      }
      return (await response.json()) as BomOntologyPublishResponse;
    });
  }

  private async getDefinitionStatusWithSession(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<BomOntologyDefinitionStatus> {
    const resolved = await this.tryResolveDefinitionReference(
      apiBase,
      headers,
      signal,
    );
    if (resolved) return this.currentStatusFromReference(resolved);

    const definition = await this.findDefinition(apiBase, headers, signal);
    if (!definition) return this.missingStatus();
    const versions = await this.listDefinitionVersions(
      apiBase,
      headers,
      signal,
      definition.id,
    );
    const target = versions.items.find(
      (version) =>
        version.semanticVersion ===
        BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
    );
    if (target?.status === 'publishing' || target?.status === 'failed') {
      return this.statusFromDefinition(definition, target, target.status);
    }
    const latestPublished = versions.items.find(
      (version) => version.status === 'published',
    );
    return this.statusFromDefinition(
      definition,
      latestPublished,
      latestPublished ? 'outdated' : 'draft',
    );
  }

  private async findDefinition(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<OntologyDefinitionSummary | undefined> {
    const query = new URLSearchParams({
      query: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
    });
    const response = await this.requestJson<OntologyDefinitionListResponse>(
      `${apiBase}/uose/ontology-definitions?${query.toString()}`,
      { method: 'GET', headers, signal },
      'list BOM ontology definitions',
    );
    return response.items.find(
      (item) => item.resourceId === BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
    );
  }

  private listDefinitionVersions(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    definitionId: string,
  ): Promise<OntologyDefinitionVersionListResponse> {
    return this.requestJson<OntologyDefinitionVersionListResponse>(
      `${apiBase}/uose/ontology-definitions/${encodeURIComponent(definitionId)}/versions`,
      { method: 'GET', headers, signal },
      'list BOM ontology definition versions',
    );
  }

  private async tryResolveDefinitionReference(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<BomOntologyResolvedDefinitionReference | undefined> {
    const query = new URLSearchParams({
      resourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
      semanticVersion:
        BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
    });
    const response = await fetch(
      `${apiBase}/uose/ontology-definitions/resolve-reference?${query.toString()}`,
      { method: 'GET', headers, signal },
    );
    if (response.status === 404) return undefined;
    if (!response.ok) {
      const detail = await safeResponseText(response);
      throw new Error(
        `resolve BOM ontology definition failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }
    return (await response.json()) as BomOntologyResolvedDefinitionReference;
  }

  private async resolveDefinitionReference(
    apiBase: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<BomOntologyResolvedDefinitionReference> {
    const query = new URLSearchParams({
      resourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
      semanticVersion:
        BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
    });
    const response = await fetch(
      `${apiBase}/uose/ontology-definitions/resolve-reference?${query.toString()}`,
      {
        method: 'GET',
        headers,
        signal,
      },
    );
    if (!response.ok) {
      const detail = await safeResponseText(response);
      throw new Error(
        `Published BOM ontology definition '${BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID}@${BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion}' could not be resolved with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }
    return (await response.json()) as BomOntologyResolvedDefinitionReference;
  }

  private async requestJson<T>(
    url: string,
    init: RequestInit,
    operation: string,
  ): Promise<T> {
    const response = await fetch(url, init);
    if (!response.ok) {
      const detail = await safeResponseText(response);
      throw new Error(
        `${operation} failed with HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      );
    }
    return (await response.json()) as T;
  }

  private async withApiSession<T>(
    scope: QuickQuotationScope,
    config: ReturnType<QuickQuotationOntologyClient['resolveConfig']>,
    operation: (session: {
      headers: Record<string, string>;
      signal: AbortSignal;
    }) => Promise<T>,
  ): Promise<T> {
    const token = resolveDataXpertAccessToken();
    const headers = dataXpertRequestHeaders(token, scope);
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), config.timeoutMs);
    try {
      return await operation({ headers, signal: abortController.signal });
    } catch (error) {
      if (abortController.signal.aborted) {
        throw new Error(
          `data-xpert request timed out after ${config.timeoutMs} ms`,
        );
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private unconfiguredStatus(): BomOntologyDefinitionStatus {
    return {
      ...this.statusBase(),
      apiConfigured: false,
      state: 'unconfigured',
    };
  }

  private missingStatus(): BomOntologyDefinitionStatus {
    return {
      ...this.statusBase(),
      apiConfigured: true,
      state: 'missing',
    };
  }

  private currentStatusFromReference(
    reference: BomOntologyResolvedDefinitionReference,
  ): BomOntologyDefinitionStatus {
    return {
      ...this.statusBase(),
      apiConfigured: true,
      state: 'current',
      definitionId: reference.definitionId,
      currentVersionNo: reference.versionNo,
      currentSemanticVersion: reference.semanticVersion,
      versionStatus: 'published',
    };
  }

  private statusFromDefinition(
    definition: OntologyDefinitionSummary,
    version: OntologyDefinitionVersionSummary | undefined,
    state: BomOntologyDefinitionStatus['state'],
  ): BomOntologyDefinitionStatus {
    return {
      ...this.statusBase(),
      apiConfigured: true,
      state,
      definitionId: definition.id,
      draftRevision: definition.draftRevision,
      publishedRevision: definition.publishedRevision,
      currentVersionNo: definition.currentVersionNo,
      currentSemanticVersion: version?.semanticVersion,
      versionStatus: version?.status,
      updatedAt: definition.updatedAt,
      publishedAt: version?.publishedAt ?? definition.publishedAt,
    };
  }

  private statusBase(): Omit<
    BomOntologyDefinitionStatus,
    'apiConfigured' | 'state'
  > {
    return {
      resourceId: BOM_QUICK_QUOTATION_ONTOLOGY_RESOURCE_ID,
      semanticVersion:
        BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion,
      baseIri: BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
      counts: {
        entityTypes: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes.length,
        relationTypes:
          BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.relationTypes.length,
        actionTypes: BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.actionTypes.length,
      },
    };
  }

  private resolveApiBase(config = this.resolveConfig()): string | undefined {
    const raw = config.apiBaseUrl;
    if (!raw?.trim()) return undefined;
    const normalized = raw.trim().replace(/\/+$/, '');
    return normalized.endsWith('/api') ? normalized : `${normalized}/api`;
  }

  private resolveConfig(scope?: Pick<QuickQuotationScope, 'organizationId'>) {
    const pluginConfig =
      this.pluginConfigResolver?.resolve<BomDocumentIntakePluginConfig>(
        BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
        {
          organizationId: scope?.organizationId,
          defaults: {},
        },
      ) ?? {};
    return resolveBomDocumentIntakePluginConfig(pluginConfig);
  }
}

async function safeResponseText(response: Response): Promise<string> {
  try {
    return (await response.text()).trim().slice(0, 500);
  } catch {
    return '';
  }
}

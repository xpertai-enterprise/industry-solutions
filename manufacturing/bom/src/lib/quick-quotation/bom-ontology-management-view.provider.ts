import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Injectable } from '@nestjs/common'
import type {
  IconDefinition,
  JsonSchemaObjectType,
  XpertExtensionViewManifest,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionRequest,
  XpertViewActionResult,
  XpertViewDataResult,
  XpertViewQuery
} from '@xpert-ai/contracts'
import {
  type IXpertViewExtensionProvider,
  renderRemoteReactIframeHtml,
  ViewExtensionProvider
} from '@xpert-ai/plugin-sdk'
import {
  AGENT_WORKBENCH_FIXED_SLOT,
  AGENT_WORKBENCH_MAIN_SLOT,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_ONTOLOGY_MANAGEMENT_PROVIDER_KEY,
  BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY,
  BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE
} from '../constants'
import { quickQuotationText } from './quick-quotation-i18n'
import { QuickQuotationOntologyClient } from './quick-quotation-ontology.client'
import {
  buildQuickQuotationOntologyTemplate,
  type QuickQuotationOntologyTemplateFormat
} from './quick-quotation-ontology-rdf'
import {
  getInputBoolean,
  getInputString,
  readPackageFile,
  remoteView,
  safeError,
  scopeFromContext,
  unsupportedEntry
} from './quick-quotation-view.helpers'

const text = quickQuotationText
const ACTION_KEYS = new Set([
  'refresh',
  'export_quick_quotation_ontology_template',
  'sync_quick_quotation_ontology_definition'
])
const actionInputSchema = {
  type: 'object',
  properties: {
    format: { type: 'string', enum: ['rdfxml', 'turtle'] },
    confirmOverwrite: { type: 'boolean' }
  }
} satisfies JsonSchemaObjectType

const VIEW_ICON = {
  type: 'svg',
  value:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/><path d="m9 8 2 2 4-4"/></svg>',
  alt: 'BOM Ontology Management'
} satisfies IconDefinition

function action(
  key: string,
  en: string,
  zh: string,
  actionType: 'refresh' | 'invoke',
  icon: string
): NonNullable<XpertExtensionViewManifest['actions']>[number] {
  return {
    key,
    label: text(en, zh),
    actionType,
    icon,
    placement: 'toolbar',
    ...(actionType === 'invoke' ? { inputSchema: actionInputSchema } : {})
  }
}

@Injectable()
@ViewExtensionProvider(BOM_ONTOLOGY_MANAGEMENT_PROVIDER_KEY)
export class BomOntologyManagementViewProvider implements IXpertViewExtensionProvider {
  constructor(private readonly ontologyClient: QuickQuotationOntologyClient) {}

  supports(context: XpertResolvedViewHostContext): boolean {
    return context.hostType === 'agent'
  }

  getViewManifests(
    _context: XpertResolvedViewHostContext,
    slot: string
  ): XpertExtensionViewManifest[] {
    if (slot !== AGENT_WORKBENCH_MAIN_SLOT && slot !== AGENT_WORKBENCH_FIXED_SLOT) return []
    const fixed = slot === AGENT_WORKBENCH_FIXED_SLOT
    return [
      {
        key: BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY,
        title: text('BOM Ontology Management', 'BOM 本体管理'),
        description: text(
          'Govern the reusable BOM ontology definition, publish it to Data Xpert, and download portable RDF templates.',
          '治理可复用的 BOM 本体定义，将其发布到 Data Xpert，并下载可移植的 RDF 模板。'
        ),
        icon: VIEW_ICON,
        hostType: 'agent',
        slot,
        order: fixed ? 23 : 13,
        refreshable: true,
        activation: { requiredFeatures: [BOM_SUPER_BOM_LIBRARY_FEATURE] },
        ...(fixed
          ? {
              workbench: {
                fixed: true,
                menu: {
                  enabled: true,
                  label: text('BOM Ontology', 'BOM 本体管理'),
                  order: 23,
                  icon: VIEW_ICON
                }
              }
            }
          : {}),
        source: {
          provider: BOM_ONTOLOGY_MANAGEMENT_PROVIDER_KEY,
          plugin: BOM_DOCUMENT_INTAKE_PLUGIN_NAME
        },
        view: remoteView(BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY),
        dataSource: {
          mode: 'platform',
          querySchema: {
            supportsPagination: false,
            supportsSearch: false,
            supportsParameters: false
          },
          cache: { enabled: false }
        },
        actions: [
          action('refresh', 'Refresh', '刷新', 'refresh', 'ri-refresh-line'),
          action(
            'sync_quick_quotation_ontology_definition',
            'Import to Data Xpert',
            '导入到 Data Xpert',
            'invoke',
            'ri-database-2-line'
          ),
          action(
            'export_quick_quotation_ontology_template',
            'Download Ontology Template',
            '下载本体模板',
            'invoke',
            'ri-file-code-line'
          )
        ],
        clientCommands: [
          {
            key: 'workbench.file.download',
            label: text('Download file', '下载文件'),
            description: text(
              'Download a generated text artifact through the Workbench host.',
              '通过工作台宿主下载生成的文本文件。'
            )
          }
        ]
      }
    ]
  }

  async getRemoteComponentEntry(
    _context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    if (
      viewKey !== BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY ||
      component.entry !== BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY
    ) {
      return unsupportedEntry()
    }
    const [appScript, appCss, react, reactDom] = await Promise.all([
      readFile(
        join(
          __dirname,
          '..',
          'remote-components',
          BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY,
          'app.js'
        ),
        'utf8'
      ),
      readFile(
        join(
          __dirname,
          '..',
          'remote-components',
          BOM_ONTOLOGY_MANAGEMENT_REMOTE_ENTRY_KEY,
          'app.css'
        ),
        'utf8'
      ),
      readPackageFile('react', 'umd/react.production.min.js'),
      readPackageFile('react-dom', 'umd/react-dom.production.min.js')
    ])
    return {
      html: renderRemoteReactIframeHtml({
        title: 'BOM Ontology Management',
        lang: 'en-US',
        reactUmd: react,
        reactDomUmd: reactDom,
        appCss,
        appScript
      }),
      contentType: 'text/html; charset=utf-8'
    }
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    _query: XpertViewQuery
  ): Promise<XpertViewDataResult> {
    if (viewKey !== BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY) return {}
    const status = await this.ontologyClient.getDefinitionStatus(
      scopeFromContext(context)
    )
    return {
      item: status,
      summary: {
        resourceId: status.resourceId,
        semanticVersion: status.semanticVersion,
        state: status.state
      },
      meta: { status }
    }
  }

  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<XpertViewActionResult> {
    if (viewKey !== BOM_ONTOLOGY_MANAGEMENT_VIEW_KEY || !ACTION_KEYS.has(actionKey)) {
      return {
        success: false,
        message: text(
          'Unsupported BOM ontology management action',
          '不支持的 BOM 本体管理操作'
        )
      }
    }
    try {
      if (actionKey === 'refresh') {
        return {
          success: true,
          refresh: true,
          message: text('BOM ontology status refreshed', 'BOM 本体状态已刷新')
        }
      }
      if (actionKey === 'export_quick_quotation_ontology_template') {
        const format = getInputString(request, 'format') ?? 'rdfxml'
        if (format !== 'rdfxml' && format !== 'turtle') {
          throw new Error("Ontology template format must be 'rdfxml' or 'turtle'")
        }
        const artifact = buildQuickQuotationOntologyTemplate(
          format as QuickQuotationOntologyTemplateFormat
        )
        return {
          success: true,
          refresh: false,
          message: text(
            `Ontology template ${artifact.fileName} downloaded`,
            `本体模板 ${artifact.fileName} 已下载`
          ),
          data: { artifact }
        }
      }
      const data = await this.ontologyClient.syncDefinition(
        scopeFromContext(context),
        { confirmOverwrite: getInputBoolean(request, 'confirmOverwrite') === true }
      )
      return {
        success: true,
        refresh: true,
        message: data.changed
          ? text(
              `BOM ontology ${data.semanticVersion} imported and published to Data Xpert`,
              `BOM 本体 ${data.semanticVersion} 已导入并发布到 Data Xpert`
            )
          : text(
              `BOM ontology ${data.semanticVersion} is already current`,
              `BOM 本体 ${data.semanticVersion} 已是最新版本`
            ),
        data
      }
    } catch (error) {
      return {
        success: false,
        message: text(
          'BOM ontology management action failed',
          'BOM 本体管理操作失败'
        ),
        data: { error: safeError(error) }
      }
    }
  }
}

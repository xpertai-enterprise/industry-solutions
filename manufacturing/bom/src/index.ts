import { z } from 'zod'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { BomDocumentIntakePlugin } from './lib/bom-document-intake.plugin'
import {
  BomDocumentIntakePluginConfigFormSchema,
  BomDocumentIntakePluginConfigSchema,
  readBomDocumentIntakePluginEnvDefaults
} from './lib/bom-document-intake.config'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
  BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
  BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
  BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
  BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
  bomDocumentIntakeTemplates
} from './lib/bom-document-intake.templates'
import {
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_ARTIFACT_NAMESPACE,
  BOM_CHANGE_GOVERNANCE_CAPABILITY,
  BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY,
  BOM_DOCUMENT_INTAKE_APP_KEY,
  BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
  BOM_DOCUMENT_INTAKE_TEMPLATE_PROVIDER_NAME,
  BOM_DOCUMENT_INTAKE_VIEW_KEY,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_DRAWING_MATERIAL_PROVIDER_KEY,
  BOM_DRAWING_MATERIAL_VIEW_KEY,
  BOM_FULL_PROCESS_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_MASTER_DATA_GOVERNANCE_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_MATERIAL_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_MATERIAL_MASTER_ADMIN_FEATURE,
  BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
  BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY,
  BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
  BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_USE_FEATURE,
  BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_QUOTATION_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY,
  BOM_QUICK_QUOTATION_PROVIDER_KEY,
  BOM_QUICK_QUOTATION_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_USE_FEATURE,
  BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_VIEW_KEY,
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_VIEW_KEY,
  BOM_ICON,
  bomArtifactName
} from './lib/constants'
import { bomMarketplaceText, localizeBomMarketplaceContents } from './lib/bom-marketplace-i18n'

export * from './lib/ontology-query.service'
export * from './lib/ontology-query.types'
export * from './lib/material-ontology/material-ontology.module'

const ConfigSchema = BomDocumentIntakePluginConfigSchema

const plugin: XpertPlugin<z.infer<typeof ConfigSchema>> = {
  meta: {
    name: BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
    version: '0.1.10',
    artifactNamespace: BOM_ARTIFACT_NAMESPACE,
    level: 'tenant',
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['workbench-view', 'assistant-tool', 'business-app'],
        capabilities: [
          BOM_DOCUMENT_INTAKE_FEATURE,
          BOM_REVIEW_WORKBENCH_CAPABILITY,
          BOM_CHANGE_GOVERNANCE_CAPABILITY,
          BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY,
          BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE,
          BOM_PBOM_LIBRARY_FEATURE,
          BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
          BOM_REFERENCE_LIBRARY_USE_FEATURE,
          BOM_TECHNICAL_NOTICE_FEATURE,
          BOM_MATERIAL_MASTER_ADMIN_FEATURE,
          BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE,
          BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
          BOM_DRAWING_MATERIAL_FEATURE,
          BOM_QUICK_QUOTATION_FEATURE,
          BOM_QUICK_QUOTATION_SOURCE_FEATURE,
          BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
          BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
          BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
          BOM_SUPER_BOM_LIBRARY_FEATURE,
          BOM_MATERIAL_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY,
          BOM_QUOTATION_ENGINEER_ASSISTANT_TEMPLATE_CAPABILITY,
          BOM_FULL_PROCESS_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY,
          BOM_MASTER_DATA_GOVERNANCE_ASSISTANT_TEMPLATE_CAPABILITY,
          BOM_AUTONOMOUS_QUICK_QUOTATION_ASSISTANT_TEMPLATE_CAPABILITY,
          BOM_AUTONOMOUS_DRAWING_MATERIAL_ASSISTANT_TEMPLATE_CAPABILITY
        ],
        marketplace: {
          contents: localizeBomMarketplaceContents([
            {
              type: 'app',
              name: BOM_DOCUMENT_INTAKE_APP_KEY,
              displayName: 'BOM Document Intake App',
              description:
                'Parse sales contracts and BOM documents, match product rows to imported BOM roots, and review changes in Workbench.',
              icon: {
                type: 'svg',
                value: BOM_ICON,
                color: '#2563eb'
              },
              operations: [
                {
                  name: 'review-bom-documents',
                  displayName: 'Review BOM documents',
                  description: 'Read parsed documents, contract rows, candidate matches, and AI review state.',
                  access: 'read'
                },
                {
                  name: 'parse-contracts-and-lines',
                  displayName: 'Parse contracts and product lines',
                  description: 'Persist parsed contract headers, product rows, technical attributes, and differences.',
                  access: 'write'
                },
                {
                  name: 'use-reference-requirements',
                  displayName: 'Use reusable reference requirements',
                  description:
                    'Search active reference requirements and compare parsed contract lines with reusable packages.',
                  access: 'write'
                },
                {
                  name: 'manage-reference-library',
                  displayName: 'Manage reusable technical agreement library',
                  description:
                    'Persist and review technical agreement packages, source documents, structured requirements, evidence, applicability, and knowledgebase indexes.',
                  access: 'admin'
                },
                {
                  name: 'govern-bom-matching',
                  displayName: 'Govern BOM matching',
                  description:
                    'Accept matches, commit BOM decisions, delete invalid rows, and dispatch AI review jobs.',
                  access: 'admin'
                }
              ]
            },
            {
              type: 'view',
              name: BOM_DOCUMENT_INTAKE_VIEW_KEY,
              displayName: 'BOM Review Workbench',
              description: 'Workbench view for imported BOMs, parsed contracts, match review, and change governance.'
            },
            {
              type: 'view',
              name: BOM_PRODUCT_PROFILE_VIEW_KEY,
              displayName: 'Data Maintenance',
              description:
                'Workbench view for imported BOM maintenance, reusable production profile review, and material master maintenance.'
            },
            {
              type: 'view',
              name: BOM_PBOM_LIBRARY_VIEW_KEY,
              displayName: 'Standard PBOM Library',
              description:
                'Independent maintenance view for customer-imported or ERP-synchronized standard production BOM trees used by quotation matching.'
            },
            {
              type: 'view',
              name: BOM_TECHNICAL_NOTICE_VIEW_KEY,
              displayName: 'Technical Notice',
              description: 'Workbench view for parsed technical notices and BOM material replacement confirmation.'
            },
            {
              type: 'view',
              name: BOM_REFERENCE_LIBRARY_VIEW_KEY,
              displayName: 'Technical Agreement Library Admin',
              description:
                'Administration workbench for reusable technical agreement packages, requirement review, and knowledgebase indexing.'
            },
            {
              type: 'view',
              name: BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
              displayName: 'BOM Matching Configuration',
              description: 'Workbench configuration view for matching rules, recall providers, and scoring weights.'
            },
            {
              type: 'view',
              name: BOM_DRAWING_MATERIAL_VIEW_KEY,
              displayName: 'Drawing Material',
              description:
                'Workbench for PDF drawing extraction, evidence review, ontology registry, and confirmed-value delivery.'
            },
            {
              type: 'view',
              name: BOM_QUICK_QUOTATION_VIEW_KEY,
              displayName: 'Quick Quotation',
              description:
                'Independent Workbench for product configuration, technical BOM review, costing, and quotation output.'
            },
            {
              type: 'view',
              name: BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
              displayName: 'Material Governance',
              description:
                'Review source-field mappings, canonical material publication, and evidence-bounded similar-material price analogies.'
            },
            {
              type: 'view',
              name: BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
              displayName: 'Super BOM Library',
              description:
                'Independent ERP-style Workbench for product families, Super BOM versions, Features, nodes, and configuration rules.'
            },
            {
              type: 'tool',
              name: BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
              displayName: 'Material Ontology Governance Tools',
              description:
                'Bounded Agent tools for source mapping proposals, canonical matching, ontology-validated judgements, import status, and reindexing.',
              operations: [
                { name: bomArtifactName('get_material_mapping_context'), description: 'Read one bounded source-record mapping context.', access: 'read' },
                { name: bomArtifactName('submit_material_mapping_judgement'), description: 'Submit evidence-bounded field mapping proposals for human review.', access: 'write' },
                { name: bomArtifactName('start_material_match'), description: 'Start a persisted canonical material match run.', access: 'write' },
                { name: bomArtifactName('get_price_match_context'), description: 'Read candidate differences without price amounts.', access: 'read' },
                { name: bomArtifactName('submit_price_match_judgement'), description: 'Submit an ontology-bounded candidate relation judgement.', access: 'write' },
                { name: bomArtifactName('get_material_import_job'), description: 'Read an allowlisted material import job status.', access: 'read' },
                { name: bomArtifactName('reindex_canonical_materials'), description: 'Queue a canonical material three-view index rebuild.', access: 'admin' }
              ]
            },
            {
              type: 'tool',
              name: BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
              displayName: 'BOM Contract Processing Tools',
              description:
                'Assistant middleware tools for contract parsing, PBOM matching, AI review persistence, and generated PBOM snapshots.',
              operations: [
                {
                  name: bomArtifactName('upsert_parsed_contract'),
                  description: 'Create or reset the parsed sales contract header.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_contract_product_line'),
                  description: 'Create or update exactly one parsed contract product line.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('finalize_parsed_contract'),
                  description: 'Finalize a parsed contract after all product rows are saved.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('match_contract_products'),
                  description: 'Match parsed contract products to candidate imported BOM roots.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('save_contract_match_ai_review'),
                  description: 'Persist AI review for one BOM contract product match.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('generate_contract_pbom'),
                  description: 'Generate an append-only PBOM snapshot from accepted contract product matches.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('report_contract_reparse_failure'),
                  description: 'Mark contract reparse as failed.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
              displayName: 'BOM Product Profile Admin Tools',
              description: 'Assistant middleware tools for creating and updating reusable BOM product profiles.',
              operations: [
                {
                  name: bomArtifactName('upsert_manual_product_profile'),
                  description: 'Create or update a manual plain-text BOM product profile.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('update_product_profile_text_field'),
                  description: 'Update one split long-text field on an existing manual BOM product profile.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
              displayName: 'Standard PBOM Library Tools',
              description:
                'Assistant middleware tools paired with the Standard PBOM Workbench for PBOM product-profile maintenance and knowledgebase indexing.',
              operations: [
                {
                  name: bomArtifactName('bind_imported_bom_to_super_bom_version'),
                  description: 'Bind one imported Standard PBOM to one exact published Super BOM version.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('update_imported_bom_profile'),
                  description: 'Initialize or update the overview of one imported Standard PBOM product profile.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_imported_bom_profile_field'),
                  description: 'Save one root-level PBOM matching field.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_imported_bom_profile_basic_attribute'),
                  description: 'Save one enterprise-defined PBOM basic matching attribute.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_imported_bom_profile_component_row'),
                  description: 'Map one imported PBOM row to one stable Super BOM role.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_imported_bom_profile_component_fact'),
                  description: 'Save one comparable PBOM component fact.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('finalize_imported_bom_profile'),
                  description: 'Finalize a staged Standard PBOM product profile.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('index_imported_boms_to_knowledgebase'),
                  description: 'Index Standard PBOM roots into a selected knowledgebase.',
                  access: 'admin'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
              displayName: 'BOM Product Profile Use Tools',
              description: 'Assistant middleware tools for reading reusable BOM product profiles as context.',
              operations: [
                {
                  name: bomArtifactName('get_product_profile_context'),
                  description: 'Read active/confirmed BOM product profile text as Assistant context.',
                  access: 'read'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
              displayName: 'BOM Technical Agreement Library Admin Tools',
              description:
                'Assistant middleware tools for reusable technical agreement package intake, source document persistence, requirement review, and Knowledgebase indexing.',
              operations: [
                {
                  name: bomArtifactName('create_reference_package'),
                  description: 'Create or update a reusable contract/project reference package.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('upsert_reference_source_document'),
                  description: 'Save one source document record for a reusable reference package.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('upsert_reference_requirement'),
                  description: 'Save one structured reference requirement with evidence and applicability.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('finalize_reference_package'),
                  description: 'Finalize or activate a reusable reference package after review.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('reindex_reference_package_to_knowledgebase'),
                  description: 'Index confirmed reference requirements into a selected knowledgebase.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('report_reference_package_failure'),
                  description: 'Mark reusable reference package intake as failed.',
                  access: 'admin'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
              displayName: 'BOM Technical Agreement Library Use Tools',
              description:
                'Assistant middleware tools for searching active reusable technical agreement requirements and comparing contract lines with reference packages.',
              operations: [
                {
                  name: bomArtifactName('search_reference_requirements'),
                  description: 'Search reusable reference requirements by structured filters and Knowledgebase recall.',
                  access: 'read'
                },
                {
                  name: bomArtifactName('compare_contract_line_with_reference_package'),
                  description: 'Compare one parsed contract product line with an active reference package.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
              displayName: 'BOM Material Master Admin Tools',
              description:
                'Assistant middleware tools for creating material master records and rebuilding their knowledgebase index.',
              operations: [
                {
                  name: bomArtifactName('upsert_material_master'),
                  description: 'Create or update one material master record.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('confirm_material_master_merge'),
                  description:
                    'Select one BomMaterialMaster as the standard material and merge other material masters into it.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('unmerge_material_master'),
                  description: 'Remove one active material master merge mapping.',
                  access: 'admin'
                },
                {
                  name: bomArtifactName('get_material_master_merge_group'),
                  description: 'Read one standard material group, active mappings, members, and audit events.',
                  access: 'read'
                },
                {
                  name: bomArtifactName('search_standard_material_masters'),
                  description: 'Search material master records that have been selected as standard materials.',
                  access: 'read'
                },
                {
                  name: bomArtifactName('find_similar_material_masters'),
                  description: 'Find TopK material master records similar to one source material master.',
                  access: 'read'
                },
                {
                  name: bomArtifactName('submit_material_master_similarity_recommendation'),
                  description: 'Save Agent-reviewed similar material recommendations for human merge confirmation.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('reindex_material_masters_to_knowledgebase'),
                  description: 'Rebuild active material master records into a selected knowledgebase.',
                  access: 'admin'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
              displayName: 'BOM Technical Notice Tools',
              description:
                'Assistant middleware tools for technical notice parsing, original BOM binding, target-material matching, and line review.',
              operations: [
                {
                  name: bomArtifactName('upsert_technical_notice'),
                  description: 'Create or reset the parsed technical notice header.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_technical_notice_change_line'),
                  description: 'Create or update exactly one parsed technical notice material change line.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('finalize_technical_notice_parse'),
                  description: 'Finalize a parsed technical notice after all change rows are saved.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('match_technical_notice_materials'),
                  description: 'Match parsed target materials against material master records.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('search_material_master'),
                  description: 'Search material master records.',
                  access: 'read'
                },
                {
                  name: bomArtifactName('save_technical_notice_line_review'),
                  description: 'Persist one technical notice line review decision.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('report_technical_notice_parse_failure'),
                  description: 'Mark technical notice parsing as failed.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
              displayName: 'Drawing Material Characteristic Tools',
              description:
                'Ordered Assistant tools for drawing run creation, classification, evidence observations, finalization, and failure recovery.',
              operations: [
                {
                  name: bomArtifactName('begin_drawing_extraction'),
                  description: 'Create a PDF extraction run or retain unsupported CAD.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('classify_drawing_material'),
                  description: 'Save material category classification evidence and return ontology targets.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('upsert_drawing_attribute_observation'),
                  description: 'Save one evidence-backed drawing attribute observation.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('finalize_drawing_extraction'),
                  description: 'Normalize, validate, and create reviewable material characteristic candidates.',
                  access: 'write'
                },
                {
                  name: bomArtifactName('report_drawing_extraction_failure'),
                  description: 'Persist a drawing extraction failure without deleting evidence.',
                  access: 'write'
                }
              ]
            },
            {
              type: 'tool',
              name: BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
              displayName: 'Autonomous Drawing Material Tools',
              description: 'Independent compact tools for fully backend-executed drawing material standardization.',
              operations: [
                { name: bomArtifactName('auto_drawing_material_submit'), description: 'Submit up to ten chat attachments for background extraction.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_wait_request'), description: 'Wait for aggregate request progress to change before returning.', access: 'read' },
                { name: bomArtifactName('auto_drawing_material_profile_excel_preview'), description: 'Preview Registry profile workbook differences without mutation.', access: 'read' },
                { name: bomArtifactName('auto_drawing_material_profile_excel_apply'), description: 'Apply a preview to validated Registry drafts without publishing.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_get_request'), description: 'Read compact aggregate status for one submitted request.', access: 'read' },
                { name: bomArtifactName('auto_drawing_material_get_run'), description: 'Read one compact paged run section by runId.', access: 'read' },
                { name: bomArtifactName('auto_drawing_material_prepare_page'), description: 'Create deterministic upright and isolated crop artifacts.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_skip'), description: 'Skip a drawing without a printed material number.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_classify'), description: 'Classify one drawing from visible evidence.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_save_observation'), description: 'Save one crop-local evidence observation.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_record_empty_crop'), description: 'Record a planned crop with no clear fact.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_finalize'), description: 'Normalize and validate the completed extraction.', access: 'write' },
                { name: bomArtifactName('auto_drawing_material_report_failure'), description: 'Close a failed run while preserving evidence.', access: 'write' }
              ]
            },
            {
              type: 'tool',
              name: BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
              displayName: 'Super BOM Library Tools',
              description:
                'Staged Assistant tools for governed Super BOM families, versions, Features, source bindings, structure roles, rules, validation, and publication.',
              operations: [
                { name: bomArtifactName('list_super_bom_families'), description: 'List Super BOM families and version summaries.', access: 'read' },
                { name: bomArtifactName('get_super_bom_version'), description: 'Read one paged section of a Super BOM version.', access: 'read' },
                { name: bomArtifactName('create_super_bom_family'), description: 'Create one Super BOM product family.', access: 'admin' },
                { name: bomArtifactName('create_super_bom_draft'), description: 'Create one editable Super BOM draft.', access: 'admin' },
                { name: bomArtifactName('update_super_bom_family'), description: 'Update one Super BOM family.', access: 'admin' },
                { name: bomArtifactName('set_super_bom_family_status'), description: 'Activate or archive one Super BOM family.', access: 'admin' },
                { name: bomArtifactName('upsert_super_bom_feature'), description: 'Save one Super BOM Feature.', access: 'admin' },
                { name: bomArtifactName('upsert_super_bom_feature_option'), description: 'Save one Feature option.', access: 'admin' },
                { name: bomArtifactName('upsert_super_bom_feature_binding'), description: 'Save one source-to-Feature binding.', access: 'admin' },
                { name: bomArtifactName('upsert_super_bom_node'), description: 'Save one abstract Super BOM structure role.', access: 'admin' },
                { name: bomArtifactName('upsert_super_bom_rule'), description: 'Save one Super BOM configuration rule.', access: 'admin' },
                { name: bomArtifactName('validate_super_bom_version'), description: 'Validate one complete Super BOM draft.', access: 'admin' },
                { name: bomArtifactName('publish_super_bom_version'), description: 'Publish one validated Super BOM draft.', access: 'admin' },
                { name: bomArtifactName('delete_super_bom_draft'), description: 'Delete one unreferenced Super BOM draft.', access: 'admin' }
              ]
            },
            {
              type: 'tool',
              name: BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
              displayName: 'Quick Quotation Workbench',
              description:
                'Assistant middleware capability that activates the Quick Quotation Workbench for product configuration, Standard PBOM matching, and technical BOM review.'
            },
            {
              type: 'tool',
              name: BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
              displayName: 'Autonomous Quick Quotation Backend Tools',
              description:
                'Independent backend Agent tools from customer Workspace attachments through locked quotation Excel export.',
              operations: [
                { name: bomArtifactName('auto_quick_quotation_list_catalog'), description: 'List active families and published Super BOM versions.', access: 'read' },
                { name: bomArtifactName('auto_quick_quotation_get_project'), description: 'Read one bounded project workflow section.', access: 'read' },
                { name: bomArtifactName('auto_quick_quotation_create_project'), description: 'Create one version-pinned quotation project.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_upload_source'), description: 'Persist and register one Workspace attachment.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_sync_sources'), description: 'Synchronize managed source extraction results.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_upsert_fact'), description: 'Save one user-provided configuration fact.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_review_fact'), description: 'Review one source candidate.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_accept_facts'), description: 'Accept bounded non-conflicting candidates.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_match_pbom_candidates'), description: 'Match governed Standard PBOM candidates.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_select_pbom_candidate'), description: 'Select one eligible PBOM candidate.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_generate_technical_bom'), description: 'Generate a versioned technical BOM.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_validate_technical_bom'), description: 'Validate a technical BOM revision.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_lock_technical_bom'), description: 'Lock a validated technical BOM revision.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_preview_costing'), description: 'Preview governed price availability.', access: 'read' },
                { name: bomArtifactName('auto_quick_quotation_create_costing'), description: 'Create a governed costing revision.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_lock_costing'), description: 'Lock a fully priced costing revision.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_create_quotation'), description: 'Create a quotation from locked costing.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_lock_quotation'), description: 'Lock the official quotation revision.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_export_excel'), description: 'Export a locked quotation as Workspace Excel.', access: 'write' }
              ]
            },
            {
              type: 'tool',
              name: BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
              displayName: 'Quick Quotation Source Extraction Tools',
              description:
                'Assistant tools for registry-driven image material observations with a version-bound Quick Quotation projection.',
              operations: [
                { name: bomArtifactName('get_quick_quotation_source_extraction_context'), description: 'Read registry categories and product-feature mappings.', access: 'read' },
                { name: bomArtifactName('classify_quick_quotation_source_material'), description: 'Classify the image and load the complete registry targets.', access: 'write' },
                { name: bomArtifactName('upsert_quick_quotation_source_observations'), description: 'Save complete evidence-backed material observations.', access: 'write' },
                { name: bomArtifactName('finalize_quick_quotation_source_extraction'), description: 'Finalize material characteristics and project mapped candidates.', access: 'write' },
                { name: bomArtifactName('report_quick_quotation_source_extraction_failure'), description: 'Persist an image source extraction failure.', access: 'write' }
              ]
            },
            {
              type: 'tool',
              name: BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
              displayName: 'Autonomous Quick Quotation Source Tools',
              description: 'Independent compact source-extraction tools used only by the autonomous quotation Assistant.',
              operations: [
                { name: bomArtifactName('auto_quick_quotation_source_context'), description: 'Read bounded source extraction context.', access: 'read' },
                { name: bomArtifactName('auto_quick_quotation_classify_source'), description: 'Classify one source with a flat evidence box.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_save_source_observation'), description: 'Save one compact evidence observation.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_finalize_source'), description: 'Finalize and project source candidates.', access: 'write' },
                { name: bomArtifactName('auto_quick_quotation_report_source_failure'), description: 'Persist source extraction failure.', access: 'write' }
              ]
            },
            {
              type: 'feature',
              name: BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
              displayName: 'BOM Product Profile Admin',
              description: 'Admin capability for creating and updating reusable BOM product profiles.'
            },
            {
              type: 'feature',
              name: BOM_PRODUCT_PROFILE_USE_FEATURE,
              displayName: 'BOM Product Profile Use',
              description: 'User capability for reading active reusable BOM product profiles as Assistant context.'
            },
            {
              type: 'feature',
              name: BOM_PBOM_LIBRARY_FEATURE,
              displayName: 'Standard PBOM Library',
              description:
                'Capability that attaches the governed Standard PBOM library Workbench to an Assistant.'
            },
            {
              type: 'feature',
              name: BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
              displayName: 'Reusable Technical Agreement Library Admin',
              description:
                'Admin capability for long-lived technical agreement packages, structured requirements, evidence, and Knowledgebase indexing.'
            },
            {
              type: 'feature',
              name: BOM_REFERENCE_LIBRARY_USE_FEATURE,
              displayName: 'Reusable Technical Agreement Library Use',
              description:
                'User capability for searching active reference requirements and comparing contract product lines with reusable package requirements.'
            },
            {
              type: 'feature',
              name: BOM_TECHNICAL_NOTICE_FEATURE,
              displayName: 'BOM Technical Notice',
              description:
                'Capability for parsing technical notices, matching target materials, reviewing material replacement rows, and maintaining material master data.'
            },
            {
              type: 'feature',
              name: BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
              displayName: 'BOM Algorithm Config Admin',
              description: 'Admin capability for BOM matching algorithm configuration.'
            },
            {
              type: 'feature',
              name: BOM_DRAWING_MATERIAL_FEATURE,
              displayName: 'Drawing Material',
              description: 'Capability for evidence-backed PDF drawing extraction, review, confirmation, and delivery.'
            },
            {
              type: 'feature',
              name: BOM_QUICK_QUOTATION_FEATURE,
              displayName: 'Quick Quotation',
              description:
                'Capability for versioned Super BOM configuration, traceable technical BOM generation, costing, and quotation output.'
            },
            {
              type: 'feature',
              name: BOM_QUICK_QUOTATION_SOURCE_FEATURE,
              displayName: 'Quick Quotation Source Extraction',
              description:
                'Internal capability for registry-driven image observations and source-candidate projection into Quick Quotation.'
            },
            {
              type: 'feature',
              name: BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
              displayName: 'Autonomous Quick Quotation',
              description: 'Independent capability for fully backend-executed Quick Quotation workflows.'
            },
            {
              type: 'feature',
              name: BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
              displayName: 'Autonomous Quick Quotation Source Extraction',
              description: 'Independent compact source-extraction capability for the autonomous quotation Assistant.'
            },
            {
              type: 'feature',
              name: BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
              displayName: 'Autonomous Drawing Material',
              description: 'Independent capability for fully backend-executed drawing standardization workflows.'
            },
            {
              type: 'feature',
              name: BOM_SUPER_BOM_LIBRARY_FEATURE,
              displayName: 'Super BOM Library',
              description:
                'Capability for governed Agent and Workbench maintenance of versioned Super BOM configuration models.'
            },
            {
              type: 'assistant-template',
              name: BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
              displayName: 'Material Engineer Assistant Template',
              description:
                'Role template for drawing material standardization and technical-notice material change verification.'
            },
            {
              type: 'assistant-template',
              name: BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
              displayName: 'Quotation Engineer Assistant Template',
              description:
                'Role template for customer contract intake, product configuration, costing, and quotation output.'
            },
            {
              type: 'assistant-template',
              name: BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
              displayName: 'Full Process Quotation Assistant Template',
              description:
                'End-to-end template from technical agreement and contract extraction through PBOM review, quotation, and formal PBOM snapshot generation.'
            },
            {
              type: 'assistant-template',
              name: BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
              displayName: 'Master Data Governance Assistant Template',
              description:
                'Role template for governed maintenance of reference libraries, product models, BOM data, material master data, ontology, and matching configuration.'
            },
            {
              type: 'assistant-template',
              name: BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
              displayName: 'Autonomous Quick Quotation Assistant Template',
              description: 'Independent backend Agent template from customer attachments to delivered quotation Excel.'
            },
            {
              type: 'assistant-template',
              name: BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
              displayName: 'Autonomous Drawing Material Assistant Template',
              description: 'Independent backend Agent template for evidence-backed multi-drawing standardization.'
            },
          ])
        },
        runtime: {
          middlewareProviders: [
            BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
            BOM_REVIEW_WORKBENCH_MIDDLEWARE_NAME,
            BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
            BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
            BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
            BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
            BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
            BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
            BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
            BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
            BOM_ALGORITHM_CONFIG_ADMIN_MIDDLEWARE_NAME,
            BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
            BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
            BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
            BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
            BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
            BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
            BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME
          ],
          viewProviders: [
            BOM_DOCUMENT_INTAKE_PROVIDER_KEY,
            BOM_DRAWING_MATERIAL_PROVIDER_KEY,
            BOM_QUICK_QUOTATION_PROVIDER_KEY,
            BOM_MATERIAL_GOVERNANCE_PROVIDER_KEY
          ],
          templateProviders: [BOM_DOCUMENT_INTAKE_TEMPLATE_PROVIDER_NAME]
        }
      }
    },
    category: 'middleware',
    icon: {
      type: 'svg',
      value: BOM_ICON,
      color: '#2563eb'
    },
    displayName: bomMarketplaceText('BOM Document Intake', 'BOM 文档接入'),
    description: bomMarketplaceText(
      'Parse BOM change documents, match contract product rows to imported BOM roots, and expose Workbench review views.',
      '解析 BOM 变更文档，将合同产品行匹配到导入的 BOM 根节点，并提供工作台复核视图。'
    ),
    keywords: ['bom', 'middleware', 'view-extension', 'remote-component', 'contract-matching'],
    author: 'XpertAI Team'
  },
  config: {
    schema: ConfigSchema,
    formSchema: BomDocumentIntakePluginConfigFormSchema,
    defaults: readBomDocumentIntakePluginEnvDefaults()
  },
  templates: bomDocumentIntakeTemplates,
  register(ctx) {
    ctx.logger.log('register bom-document-intake plugin')
    return { module: BomDocumentIntakePlugin, global: true }
  },
  async onStart(ctx) {
    ctx.logger.log('bom-document-intake plugin started')
  },
  async onStop(ctx) {
    ctx.logger.log('bom-document-intake plugin stopped')
  }
}

export default plugin

export { DrawingRecognitionBatchService } from './lib/drawing-material/drawing-recognition-batch.service'
export type {
  DrawingBatchQuoteSnapshotCharacteristicV1,
  DrawingBatchQuoteSnapshotMaterialV1,
  DrawingBatchQuoteSnapshotV1,
  DrawingLibraryDocumentDto,
  DrawingMaterialAssociationDto,
  DrawingSimilarityCandidateDto,
  DrawingSimilaritySearchDto
} from './lib/drawing-material/drawing-material.types'

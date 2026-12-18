import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { BomMaterialMaster } from '../entities'
import { MaterialCatalogService } from './catalog/material-catalog.service'
import { MATERIAL_ONTOLOGY_ENTITIES } from './entities'
import { UnitNormalizerService } from './normalization/unit-normalizer.service'
import { MaterialNormalizerService } from './normalization/material-normalizer.service'
import { MaterialOntologyValidatorService } from './normalization/material-ontology-validator.service'
import { CanonicalMaterialService } from './master/canonical-material.service'
import { MaterialOntologyConfigService } from './indexing/material-ontology-config.service'
import { MaterialVectorIndexPort } from './indexing/material-vector-index.port'
import { KnowledgebaseMaterialVectorIndexAdapter } from './indexing/knowledgebase-vector-index.adapter'
import { MaterialIndexQueueService } from './indexing/material-index-queue.service'
import { MaterialIndexProcessor } from './indexing/material-index.processor'
import { CandidateRecallService } from './matching/candidate-recall.service'
import { CandidateScoreService } from './matching/candidate-score.service'
import { MaterialMatchEngineService } from './matching/material-match-engine.service'
import { MaterialMatchQueueService } from './matching/material-match-queue.service'
import { MaterialMatchProcessor } from './matching/material-match.processor'
import { MatchDecisionService } from './matching/match-decision.service'
import { UoseMaterialSourceClient } from './ingestion/uose-material-source.client'
import { ExcelMaterialSourceAdapter } from './ingestion/adapters/excel-source.adapter'
import { SapODataMaterialSourceAdapter } from './ingestion/adapters/sap-odata-source.adapter'
import {
  ErpResourceMaterialSourceAdapter,
  PlmMaterialSourceAdapter
} from './ingestion/adapters/uose-resource-source.adapter'
import { MaterialMappingService } from './ingestion/material-mapping.service'
import { MaterialImportService } from './ingestion/material-import.service'
import { MaterialImportQueueService } from './ingestion/material-import-queue.service'
import { MaterialImportProcessor } from './ingestion/material-import.processor'
import { MaterialGovernanceMiddleware } from './governance/material-governance.middleware'
import { MaterialGovernanceQueryService } from './governance/material-governance-query.service'
import { MaterialGovernanceViewProvider } from './governance/material-governance-view.provider'
import { MaterialOntologyUoseClient } from './projection/material-ontology-uose.client'
import { MaterialOntologyProjectorService } from './projection/material-ontology-projector.service'
import { MaterialOntologyProjectionQueueService } from './projection/material-ontology-projection-queue.service'
import { MaterialOntologyProjectionProcessor } from './projection/material-ontology-projection.processor'

const MATERIAL_ONTOLOGY_DEPENDENCY_ENTITIES = [
  BomMaterialMaster
]

const MATERIAL_ONTOLOGY_SERVICES = [
  MaterialCatalogService,
  UnitNormalizerService,
  MaterialNormalizerService,
  MaterialOntologyValidatorService,
  CanonicalMaterialService,
  MaterialOntologyConfigService,
  KnowledgebaseMaterialVectorIndexAdapter,
  { provide: MaterialVectorIndexPort, useExisting: KnowledgebaseMaterialVectorIndexAdapter },
  MaterialIndexQueueService,
  MaterialIndexProcessor,
  CandidateRecallService,
  CandidateScoreService,
  MaterialMatchEngineService,
  MaterialMatchQueueService,
  MaterialMatchProcessor,
  MatchDecisionService,
  UoseMaterialSourceClient,
  ExcelMaterialSourceAdapter,
  SapODataMaterialSourceAdapter,
  ErpResourceMaterialSourceAdapter,
  PlmMaterialSourceAdapter,
  MaterialMappingService,
  MaterialImportService,
  MaterialImportQueueService,
  MaterialImportProcessor,
  MaterialOntologyUoseClient,
  MaterialOntologyProjectorService,
  MaterialOntologyProjectionQueueService,
  MaterialOntologyProjectionProcessor,
  MaterialGovernanceMiddleware,
  MaterialGovernanceQueryService,
  MaterialGovernanceViewProvider
]

@Module({
  imports: [TypeOrmModule.forFeature([...MATERIAL_ONTOLOGY_ENTITIES, ...MATERIAL_ONTOLOGY_DEPENDENCY_ENTITIES])],
  providers: MATERIAL_ONTOLOGY_SERVICES,
  exports: [
    MaterialCatalogService,
    UnitNormalizerService,
    MaterialNormalizerService,
    MaterialOntologyValidatorService,
    CanonicalMaterialService,
    MaterialVectorIndexPort,
    MaterialIndexQueueService,
    MaterialMatchEngineService,
    MaterialMatchQueueService,
    MatchDecisionService,
    MaterialMappingService,
    MaterialImportService,
    MaterialImportQueueService,
    MaterialOntologyProjectorService,
    MaterialOntologyProjectionQueueService,
    MaterialGovernanceMiddleware,
    MaterialGovernanceQueryService,
    MaterialGovernanceViewProvider
  ]
})
export class BomMaterialOntologyModule {}

export * from './contracts'
export * from './entities'
export * from './catalog/material-ontology.manifest'
export * from './catalog/material-catalog.service'
export * from './catalog/material-ontology-rdf'
export * from './catalog/material-ontology-definition'
export * from './normalization/unit-normalizer.service'
export * from './normalization/material-normalizer.service'
export * from './normalization/material-ontology-validator.service'
export * from './master/canonical-material.service'
export * from './indexing/canonical-embedding-serializer'
export * from './indexing/material-vector-index.port'
export * from './matching/material-match-engine.service'
export * from './matching/material-match-queue.service'
export * from './matching/match-decision.service'
export * from './ingestion/material-import.service'
export * from './ingestion/material-mapping.service'
export * from './projection/material-ontology-projector.service'
export * from './projection/material-ontology-projection-queue.service'
export * from './governance/material-governance.middleware'
export * from './governance/material-governance-view.provider'

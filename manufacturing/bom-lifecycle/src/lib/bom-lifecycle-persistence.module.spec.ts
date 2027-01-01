import 'reflect-metadata'
import { EntitiesMetadataStorage } from '@nestjs/typeorm/dist/entities-metadata.storage'
import { DataSource } from 'typeorm'
import { BomLifecyclePersistenceModule, BOM_LIFECYCLE_REGISTERED_ENTITIES } from './bom-lifecycle-persistence.module'
import { BomPipelineProjectionEntity, BomPipelineRefreshEntity } from './integration/project-pipeline/bom-pipeline.entity'
import { OPERATIONS_ENTITIES } from './operations/infrastructure/operations.entities'
import { BomSopReceiptEntity } from './sop-pipeline/sop-receipt.entity'

class MetadataDataSource extends DataSource {
  prepareMetadata() { return this.buildMetadatas() }
}

it('resolves pipeline and operations repositories from Nest auto-loaded entities without schema writes', async () => {
  expect(BomLifecyclePersistenceModule).toBeDefined()
  const entities = EntitiesMetadataStorage.getEntitiesByDataSource('default')
  const source = new MetadataDataSource({ type: 'postgres', entities, synchronize: false })
  await source.prepareMetadata()

  for (const entity of BOM_LIFECYCLE_REGISTERED_ENTITIES) {
    expect(source.getRepository(entity).metadata.tableName).toMatch(/^plugin_bom_lifecycle_/)
  }
  expect(source.getMetadata(BomPipelineProjectionEntity).findColumnWithPropertyName('snapshot')?.type).toBe('jsonb')
  expect(source.getMetadata(BomPipelineRefreshEntity).findColumnWithPropertyName('deliveredAt')?.isNullable).toBe(true)
  expect(source.hasMetadata(BomSopReceiptEntity)).toBe(true)
  expect(source.getMetadata(BomSopReceiptEntity).findColumnWithPropertyName('output')?.type).toBe('jsonb')
  for (const entity of OPERATIONS_ENTITIES) expect(source.hasMetadata(entity)).toBe(true)
})

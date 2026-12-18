import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { MaterialPriceCondition, MaterialPriceList, MATERIAL_PRICING_ENTITIES } from './material-pricing.entities'
import { MaterialPriceImportService } from './material-price-import.service'
import { MaterialPriceOntologyService } from './material-price-ontology.service'
import { MaterialSourceSystem } from '../material-ontology/entities'
import { BomMaterialOntologyModule } from '../material-ontology/material-ontology.module'

@Module({
  imports: [
    BomMaterialOntologyModule,
    TypeOrmModule.forFeature([...MATERIAL_PRICING_ENTITIES, MaterialSourceSystem])
  ],
  providers: [MaterialPriceImportService, MaterialPriceOntologyService],
  exports: [TypeOrmModule, MaterialPriceImportService, MaterialPriceOntologyService]
})
export class BomMaterialPricingModule {}

export { MaterialPriceCondition, MaterialPriceList }
export * from './material-pricing.entities'
export * from './material-price-import.service'
export * from './material-price-ontology.service'

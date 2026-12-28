import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { BomSopPipelineService } from './service'
import { BomSopReceiptEntity } from './sop-receipt.entity'

@Module({
  imports: [TypeOrmModule.forFeature([BomSopReceiptEntity])],
  providers: [BomSopPipelineService],
  exports: [BomSopPipelineService]
})
export class BomSopPipelineModule {}

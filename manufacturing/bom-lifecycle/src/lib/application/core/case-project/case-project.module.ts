import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { LifecycleCaseEntity } from '../../../infrastructure/entities'
import { CaseProjectService } from './case-project.service'
import { CaseAgentDispatchService } from './case-agent-dispatch.service'

@Module({
  imports: [TypeOrmModule.forFeature([LifecycleCaseEntity])],
  providers: [CaseProjectService, CaseAgentDispatchService],
  exports: [CaseProjectService, CaseAgentDispatchService]
})
export class CaseProjectModule {}

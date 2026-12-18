import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import type { LifecycleScope } from '../../domain/types'
import { LifecycleCaseEntity, CustomerKnowledgeFolderEntity } from '../../infrastructure/entities'
import { LifecycleCustomerEntity } from '../../infrastructure/entities/lifecycle-customer.entity'
import { scopedColumns, scopedWhere } from './scope'

@Injectable()
export class LifecycleCustomerService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async create(customerCode: string, scope: LifecycleScope) {
    const repository = this.dataSource.getRepository(LifecycleCustomerEntity)
    // The scoped unique key makes retries and concurrent creation safe.
    await repository.createQueryBuilder().insert().values({ ...scopedColumns(scope), customerCode }).orIgnore().execute()
    return { customerCode }
  }

  async list(scope: LifecycleScope, page = 1, pageSize = 20, search = '') {
    const manager = this.dataSource.manager
    const cases = manager.getRepository(LifecycleCaseEntity).createQueryBuilder('c')
      .select('c."customerCode"', 'customerCode').addSelect('COUNT(c.id)', 'caseCount').addSelect('MAX(c.updatedAt)', 'updatedAt')
      .where(scopedWhere<LifecycleCaseEntity>(scope, {})).groupBy('c.customerCode')
    const customers = manager.getRepository(LifecycleCustomerEntity).createQueryBuilder('c')
      .select('c."customerCode"', 'customerCode').addSelect('0', 'caseCount').addSelect('c."updatedAt"', 'updatedAt')
      .where(scopedWhere<LifecycleCustomerEntity>(scope, {}))
    const folders = manager.getRepository(CustomerKnowledgeFolderEntity).createQueryBuilder('c')
      .select('c."customerCode"', 'customerCode').addSelect('0', 'caseCount').addSelect('MAX(c.updatedAt)', 'updatedAt')
      .where(scopedWhere<CustomerKnowledgeFolderEntity>(scope, {})).groupBy('c.customerCode')
    const union = [cases, customers, folders].map((query) => query.getQuery()).join(' UNION ALL ')
    const rows = await manager.createQueryBuilder().select('customer."customerCode"', 'customerCode')
      .addSelect('SUM(customer."caseCount")', 'caseCount').addSelect('MAX(customer."updatedAt")', 'updatedAt')
      .from(`(${union})`, 'customer').setParameters(cases.getParameters())
      .where('customer."customerCode" IS NOT NULL AND TRIM(customer."customerCode") <> \'\'')
      .andWhere('customer."customerCode" ILIKE :search', { search: `%${search.trim()}%` })
      .groupBy('customer."customerCode"').orderBy('MAX(customer."updatedAt")', 'DESC').addOrderBy('customer."customerCode"', 'ASC')
      .offset((page - 1) * pageSize).limit(pageSize + 1)
      .getRawMany<{ customerCode: string; caseCount: string; updatedAt: Date | string }>()
    return rows.map((row) => ({ ...row, caseCount: Number(row.caseCount), updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt }))
  }
}

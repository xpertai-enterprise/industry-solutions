import { Column, Entity, Index } from 'typeorm'
import { lifecycleTableName } from '../../constants'
import { LifecycleScopedEntity } from './base.entity'

/** A customer can exist before its first BOM scenario. */
@Entity(lifecycleTableName('customer'))
@Index(['scopeKey', 'customerCode'], { unique: true })
export class LifecycleCustomerEntity extends LifecycleScopedEntity {
  @Column({ type: 'varchar', length: 80 })
  customerCode!: string
}

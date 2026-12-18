import { bomArtifactTableName } from '../constants'
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn
} from 'typeorm'
import { BomWorkOrder } from './bom-work-order.entity'
import type { BomMaterialAiProfile } from '../types'

@Entity(bomArtifactTableName('material_item'))
@Index(['tenantId', 'organizationId', 'workOrderId'])
@Index(['tenantId', 'organizationId', 'rootId', 'parentId'])
@Index(['tenantId', 'organizationId', 'itemNumber', 'version'])
export class BomMaterialItem {
  @PrimaryGeneratedColumn('uuid', { comment: '主键ID' })
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '租户ID' })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '组织ID' })
  organizationId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '助手ID' })
  assistantId?: string

  @Column({ type: 'varchar', nullable: true, comment: '创建者ID' })
  createdById?: string

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '关联BOM工单ID' })
  workOrderId?: string

  @ManyToOne(() => BomWorkOrder, {
    nullable: true,
    onDelete: 'SET NULL'
  })
  @JoinColumn({ name: 'workOrderId' })
  workOrder?: BomWorkOrder

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '导入批次ID' })
  importBatchId?: string

  @Column({ type: 'varchar', nullable: true, comment: '来源文件名' })
  sourceFileName?: string

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '来源文件哈希' })
  sourceFileHash?: string

  @Column({ type: 'varchar', nullable: true, comment: '工作表名称' })
  worksheetName?: string

  @Column({ type: 'timestamptz', nullable: true, comment: '导入时间' })
  importedAt?: Date

  @Column({ type: 'varchar', nullable: true, comment: '导入者ID' })
  importedById?: string

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '父节点ID' })
  parentId?: string

  @ManyToOne(() => BomMaterialItem, (item) => item.children, {
    nullable: true,
    onDelete: 'CASCADE'
  })
  @JoinColumn({ name: 'parentId' })
  parent?: BomMaterialItem

  @OneToMany(() => BomMaterialItem, (item) => item.parent)
  children?: BomMaterialItem[]

  @Index()
  @Column({ type: 'uuid', nullable: true, comment: '根节点ID' })
  rootId?: string

  @Column({ type: 'int', nullable: true, comment: '同级排序' })
  sortIndex?: number

  @Index()
  @Column({ type: 'int', nullable: true, comment: '结构级别' })
  structureLevel?: number

  @Index()
  @Column({ type: 'varchar', nullable: true, comment: '编号' })
  itemNumber?: string

  @Column({ type: 'varchar', nullable: true, comment: '名称' })
  name?: string

  @Column({ type: 'text', nullable: true, comment: '中文描述' })
  chineseDescription?: string

  @Column({ type: 'varchar', nullable: true, comment: '数量' })
  quantity?: string

  @Column({ type: 'text', nullable: true, comment: '位号' })
  referenceDesignator?: string

  @Column({ type: 'text', nullable: true, comment: '备注' })
  remark?: string

  @Column({ type: 'varchar', nullable: true, comment: '版本' })
  version?: string

  @Column({ type: 'varchar', nullable: true, comment: '包含选项' })
  includeOption?: string

  @Column({ type: 'varchar', nullable: true, comment: '部门' })
  department?: string

  @Column({ type: 'varchar', nullable: true, comment: '材质' })
  material?: string

  @Column({ type: 'varchar', nullable: true, comment: '材料毛重' })
  materialGrossWeight?: string

  @Column({ type: 'varchar', nullable: true, comment: '参考' })
  reference?: string

  @Column({ type: 'varchar', nullable: true, comment: '参考物料号' })
  referenceMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '仓储地点' })
  storageLocation?: string

  @Column({ type: 'varchar', nullable: true, comment: '产品代码' })
  productCode?: string

  @Column({ type: 'varchar', nullable: true, comment: '常规状况' })
  generalCondition?: string

  @Column({ type: 'varchar', nullable: true, comment: '成本目标价（元）' })
  targetCostPriceCny?: string

  @Column({ type: 'varchar', nullable: true, comment: '成品' })
  finishedProduct?: string

  @Column({ type: 'text', nullable: true, comment: '成品描述' })
  finishedProductDescription?: string

  @Column({ type: 'varchar', nullable: true, comment: '创建时间' })
  sourceCreatedTime?: string

  @Column({ type: 'varchar', nullable: true, comment: '创建者' })
  sourceCreator?: string

  @Column({ type: 'varchar', nullable: true, comment: '大小/量纲' })
  sizeOrDimension?: string

  @Column({ type: 'varchar', nullable: true, comment: '代号' })
  code?: string

  @Column({ type: 'varchar', nullable: true, comment: '单位' })
  unit?: string

  @Column({ type: 'varchar', nullable: true, comment: '地址' })
  address?: string

  @Column({ type: 'varchar', nullable: true, comment: '对象类型' })
  objectType?: string

  @Column({ type: 'varchar', nullable: true, comment: '对象类型指示符' })
  objectTypeIndicator?: string

  @Column({ type: 'text', nullable: true, comment: '发布返回信息(ERP)' })
  erpReleaseReturnInfo?: string

  @Column({ type: 'varchar', nullable: true, comment: '放大后数量' })
  expandedQuantity?: string

  @Column({ type: 'varchar', nullable: true, comment: '辅料信息' })
  auxiliaryMaterialInfo?: string

  @Column({ type: 'varchar', nullable: true, comment: '更改标记' })
  changeMark?: string

  @Column({ type: 'varchar', nullable: true, comment: '更改状况' })
  changeStatus?: string

  @Column({ type: 'varchar', nullable: true, comment: '工厂视图' })
  plantView?: string

  @Column({ type: 'text', nullable: true, comment: '工艺备注' })
  processRemark?: string

  @Column({ type: 'varchar', nullable: true, comment: '工艺路线' })
  routing?: string

  @Column({ type: 'varchar', nullable: true, comment: '工作量 X' })
  workloadX?: string

  @Column({ type: 'varchar', nullable: true, comment: '工作量 Y' })
  workloadY?: string

  @Column({ type: 'varchar', nullable: true, comment: '工作量 Z' })
  workloadZ?: string

  @Column({ type: 'varchar', nullable: true, comment: '共享状况' })
  sharingStatus?: string

  @Column({ type: 'varchar', nullable: true, comment: '构建状况' })
  buildStatus?: string

  @Column({ type: 'varchar', nullable: true, comment: '国家/地区' })
  countryOrRegion?: string

  @Column({ type: 'varchar', nullable: true, comment: '环保属性' })
  environmentalAttribute?: string

  @Column({ type: 'varchar', nullable: true, comment: '检索号' })
  retrievalNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '精度' })
  precision?: string

  @Column({ type: 'varchar', nullable: true, comment: '净重' })
  netWeight?: string

  @Column({ type: 'varchar', nullable: true, comment: '可配置模块' })
  configurableModule?: string

  @Column({ type: 'varchar', nullable: true, comment: '客户编号' })
  customerNo?: string

  @Column({ type: 'text', nullable: true, comment: '历史分类节点' })
  historicalClassificationNode?: string

  @Column({ type: 'text', nullable: true, comment: '历史分类属性' })
  historicalClassificationAttribute?: string

  @Column({ type: 'varchar', nullable: true, comment: '零件被使用次数' })
  partUsageCount?: string

  @Column({ type: 'varchar', nullable: true, comment: '默认单位' })
  defaultUnit?: string

  @Column({ type: 'varchar', nullable: true, comment: '默认追踪代码' })
  defaultTraceCode?: string

  @Column({ type: 'text', nullable: true, comment: '材料定额备注' })
  materialQuotaRemark?: string

  @Column({ type: 'varchar', nullable: true, comment: '旧物料号' })
  legacyMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '排序字符串' })
  sortString?: string

  @Column({ type: 'varchar', nullable: true, comment: '前置任务视图版本' })
  previousTaskViewVersion?: string

  @Column({ type: 'varchar', nullable: true, comment: '旧料号' })
  previousMaterialNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '上次修改时间' })
  sourceLastModifiedTime?: string

  @Column({ type: 'varchar', nullable: true, comment: '上下文' })
  context?: string

  @Column({ type: 'varchar', nullable: true, comment: '生命周期模板' })
  lifecycleTemplate?: string

  @Column({ type: 'varchar', nullable: true, comment: '使用' })
  usage?: string

  @Column({ type: 'varchar', nullable: true, comment: '视图' })
  view?: string

  @Column({ type: 'varchar', nullable: true, comment: '数量' })
  bomQuantity?: string

  @Column({ type: 'varchar', nullable: true, comment: '数量选项' })
  quantityOption?: string

  @Column({ type: 'varchar', nullable: true, comment: '所有者' })
  owner?: string

  @Column({ type: 'varchar', nullable: true, comment: '图号' })
  drawingNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '外部' })
  external?: string

  @Column({ type: 'varchar', nullable: true, comment: '位置' })
  position?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料发布时间' })
  materialReleaseTime?: string

  @Column({ type: 'varchar', nullable: true, comment: '扩工厂状态(ERP)' })
  extendedPlantStatusErp?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料发布状态(MES)' })
  materialReleaseStatusMes?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料放大倍数' })
  materialMagnification?: string

  @Column({ type: 'text', nullable: true, comment: '物料分类' })
  materialClassification?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料类型' })
  materialType?: string

  @Column({ type: 'varchar', nullable: true, comment: '物料组' })
  materialGroup?: string

  @Column({ type: 'varchar', nullable: true, comment: '行号' })
  rowNo?: string

  @Column({ type: 'varchar', nullable: true, comment: '行业领域' })
  industrySector?: string

  @Column({ type: 'varchar', nullable: true, comment: '修改者' })
  sourceModifier?: string

  @Column({ type: 'varchar', nullable: true, comment: '选用状态' })
  selectionStatus?: string

  @Column({ type: 'varchar', nullable: true, comment: '源' })
  source?: string

  @Column({ type: 'varchar', nullable: true, comment: '重量（毛重）' })
  grossWeight?: string

  @Column({ type: 'varchar', nullable: true, comment: '重量单位' })
  weightUnit?: string

  @Column({ type: 'varchar', nullable: true, comment: '装配模式' })
  assemblyMode?: string

  @Column({ type: 'varchar', nullable: true, comment: '状态' })
  status?: string

  @Column({ type: 'varchar', nullable: true, comment: '追踪代码' })
  traceCode?: string

  @Column({ type: 'varchar', nullable: true, comment: '资源大类' })
  resourceCategory?: string

  @Column({ type: 'varchar', nullable: true, comment: '资源小类' })
  resourceSubcategory?: string

  @Column({ type: 'varchar', nullable: true, comment: '最新' })
  latest?: string

  @Column({ type: 'text', nullable: true, comment: 'BOM备注' })
  bomRemark?: string

  @Column({ type: 'varchar', nullable: true, comment: 'BOM发布状态(ERP)' })
  bomReleaseStatusErp?: string

  @Column({ type: 'varchar', nullable: true, comment: 'BOM发布状态(MES)' })
  bomReleaseStatusMes?: string

  @Column({ type: 'varchar', nullable: true, comment: 'BOM可选' })
  bomOptional?: string

  @Column({ type: 'text', nullable: true, comment: 'BOM描述' })
  bomDescription?: string

  @Column({ type: 'jsonb', nullable: true, comment: 'AI理解BOM画像任务状态' })
  aiProfile?: BomMaterialAiProfile

  @Column({ type: 'varchar', nullable: true, comment: 'BOM用途' })
  bomUsage?: string

  @Column({ type: 'varchar', nullable: true, comment: 'ERP 验证代码' })
  erpValidationCode?: string

  @Column({ type: 'varchar', nullable: true, comment: 'SAP工厂' })
  sapPlant?: string

  @Column({ type: 'varchar', nullable: true, comment: 'WMS发布状态' })
  wmsReleaseStatus?: string

  @Column({ type: 'text', nullable: true, comment: 'wms返回信息' })
  wmsReturnInfo?: string

  @CreateDateColumn({ type: 'timestamptz', comment: '记录创建时间' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz', comment: '记录更新时间' })
  updatedAt?: Date
}

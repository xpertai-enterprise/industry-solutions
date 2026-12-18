import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { bomArtifactTableName } from '../constants'
import type {
  DrawingRegistryAttributeInput,
  DrawingRegistryValidationIssue
} from './drawing-material.types'

export type DrawingRegistryExcelImportStatus = 'previewed' | 'applying' | 'applied' | 'failed'
export type DrawingRegistryExcelImportSource = 'workbench' | 'agent'
export type DrawingRegistryExcelOperation = 'upsert' | 'deprecate'
export type DrawingRegistryExcelDifferenceType =
  | 'category_add'
  | 'category_update'
  | 'attribute_add'
  | 'attribute_update'
  | 'attribute_deprecate'
  | 'unchanged'

export interface DrawingRegistryExcelImportRow {
  rowNumber: number
  operation: DrawingRegistryExcelOperation
  attributeCode: string
  attribute?: DrawingRegistryAttributeInput
}

export interface DrawingRegistryExcelImportCategoryPlan {
  categoryCode: string
  categoryName: string
  categoryDescription?: string
  classificationHints: string[]
  requestedVersion?: string
  existing: boolean
  baselineActiveVersion?: string
  baselineDraftVersion?: string
  baselineDraftRevision?: number
  rows: DrawingRegistryExcelImportRow[]
}

export interface DrawingRegistryExcelImportDifference {
  type: DrawingRegistryExcelDifferenceType
  categoryCode: string
  attributeCode?: string
  changedFields?: string[]
  rowNumber?: number
}

export interface DrawingRegistryExcelImportPlan {
  categories: DrawingRegistryExcelImportCategoryPlan[]
  differences: DrawingRegistryExcelImportDifference[]
  blockingIssues: DrawingRegistryValidationIssue[]
  warnings: DrawingRegistryValidationIssue[]
  rowCount: number
}

export interface DrawingRegistryExcelImportCategoryResult {
  categoryCode: string
  version: string
  revision: number
  status: 'validated' | 'needs_review'
  errors: number
  warnings: number
  issues: DrawingRegistryValidationIssue[]
}

export interface DrawingRegistryExcelImportResult {
  status: 'validated' | 'needs_review'
  changeSummary: string
  categories: DrawingRegistryExcelImportCategoryResult[]
  appliedCount: number
  skippedCount: number
}

@Entity(bomArtifactTableName('drawing_registry_excel_import'))
@Index(['tenantId', 'organizationId', 'createdAt'])
@Index(['tenantId', 'organizationId', 'status'])
export class DrawingRegistryExcelImport {
  @PrimaryGeneratedColumn('uuid')
  id?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  tenantId?: string

  @Index()
  @Column({ type: 'varchar', nullable: true })
  organizationId?: string

  @Column({ type: 'varchar', nullable: true })
  createdById?: string

  @Column({ type: 'varchar' })
  source!: DrawingRegistryExcelImportSource

  @Column({ type: 'varchar' })
  status!: DrawingRegistryExcelImportStatus

  @Column({ type: 'varchar' })
  fileName!: string

  @Column({ type: 'varchar' })
  fileHash!: string

  @Column({ type: 'jsonb' })
  plan!: DrawingRegistryExcelImportPlan

  @Column({ type: 'jsonb', nullable: true })
  result?: DrawingRegistryExcelImportResult

  @Column({ type: 'varchar', nullable: true })
  appliedById?: string

  @Column({ type: 'timestamptz', nullable: true })
  appliedAt?: Date

  @Column({ type: 'varchar', nullable: true })
  errorCode?: string

  @Column({ type: 'text', nullable: true })
  errorMessage?: string

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt?: Date

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt?: Date
}

export const DRAWING_REGISTRY_EXCEL_IMPORT_ENTITIES = [DrawingRegistryExcelImport]

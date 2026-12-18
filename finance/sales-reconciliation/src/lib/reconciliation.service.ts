import { isProjectFile } from './project-file-reference'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { buildReconciliationExport, type ExportSelection } from './reconciliation-export'
import { ILike, In, IsNull, type FindOptionsWhere, type Repository } from 'typeorm'
import {
  ReconciliationAuditEvent,
  ReconciliationBatch,
  ReconciliationExceptionCase,
  ReconciliationExportArtifact,
  ReconciliationInvoiceRecord,
  ReconciliationMasterData,
  ReconciliationReviewAction,
  ReconciliationRule,
  ReconciliationRun,
  ReconciliationSourceFile
} from './entities'
import { computeReconciliation, type RuleSnapshot } from './reconciliation-engine'
import {
  auditDto,
  batchDto,
  cloneReadiness,
  copyWithoutGenerated,
  escapeLike,
  exceptionDto,
  invoiceDto,
  normalizeSourceReadiness,
  normalizePage,
  normalizePageSize,
  roundMoney,
  ruleDto,
  runDto,
  safeError,
  safeFileName,
  sourceRoleLabel
} from './reconciliation-view-model'
import { scopeColumns, scopeWhere } from './scope'
import { parseSourceWorkbook } from './source-parser'
import { executionReference } from './execution-reference'
import type {
  BatchTotals,
  InvoiceDraftChange,
  PageRequest,
  ReconciliationScope,
  ReviewDecision,
  SourceReadiness,
  SourceRole,
  StoredFileReference
} from './types'

type CreateBatchInput = {
  companyCode: string
  companyName: string
  fiscalYear: number
  period: number
}

type ImportSourceInput = {
  batchId: string
  role: SourceRole
  buffer: Buffer
  originalName: string
  mimeType: string
  fileReference?: StoredFileReference
  fileAssetId?: string
  actorId?: string | null
}

const DEFAULT_TOTALS: BatchTotals = {
  sapGross: 0,
  goldenGross: 0,
  differenceGross: 0,
  invoiceCount: 0,
  matchedCount: 0,
  exceptionCount: 0,
  blockingCount: 0,
  customerCount: 0
}

const EMPTY_READINESS: SourceReadiness = {
  golden_tax: { ready: false },
  sap_invoice: { ready: false },
  customer_master: { ready: false },
  material_master: { ready: false }
}

@Injectable()
export class SalesReconciliationService {
  constructor(
    private readonly projects: ReconciliationProjectService,
    @InjectRepository(ReconciliationBatch)
    private readonly batches: Repository<ReconciliationBatch>,
    @InjectRepository(ReconciliationSourceFile)
    private readonly sourceFiles: Repository<ReconciliationSourceFile>,
    @InjectRepository(ReconciliationInvoiceRecord)
    private readonly invoices: Repository<ReconciliationInvoiceRecord>,
    @InjectRepository(ReconciliationMasterData)
    private readonly masterData: Repository<ReconciliationMasterData>,
    @InjectRepository(ReconciliationRule)
    private readonly rules: Repository<ReconciliationRule>,
    @InjectRepository(ReconciliationExceptionCase)
    private readonly exceptions: Repository<ReconciliationExceptionCase>,
    @InjectRepository(ReconciliationReviewAction)
    private readonly reviewActions: Repository<ReconciliationReviewAction>,
    @InjectRepository(ReconciliationRun)
    private readonly runs: Repository<ReconciliationRun>,
    @InjectRepository(ReconciliationExportArtifact)
    private readonly exports: Repository<ReconciliationExportArtifact>,
    @InjectRepository(ReconciliationAuditEvent)
    private readonly auditEvents: Repository<ReconciliationAuditEvent>
  ) {}

  async createBatch(scope: ReconciliationScope, input: CreateBatchInput) {
    requirePeriod(input.fiscalYear, input.period)
    const project = await this.projects.ensurePeriod(scope, input)
    await this.projects.assertAccess(scope, project, 'edit')
    const existing = await this.batches.find({
      where: {
        ...scopeWhere<ReconciliationBatch>(scope),
        companyCode: input.companyCode.trim(),
        fiscalYear: input.fiscalYear,
        period: input.period
      },
      order: { revisionNo: 'DESC' },
      take: 1
    })
    if (existing[0] && existing[0].status !== 'sealed') {
      await this.projects.assertBatch(scope, existing[0], 'edit')
      return existing[0]
    }
    const revisionNo = (existing[0]?.revisionNo ?? 0) + 1
    const batch = await this.batches.save(this.batches.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      businessProjectId: project.id,
      batchCode: `${input.companyCode}-${input.fiscalYear}-${String(input.period).padStart(2, '0')}-R${revisionNo}`,
      companyCode: input.companyCode.trim(),
      companyName: input.companyName.trim(),
      fiscalYear: input.fiscalYear,
      period: input.period,
      revisionNo,
      status: 'draft',
      sourceReadiness: cloneReadiness(),
      totals: { ...DEFAULT_TOTALS },
      parentBatchId: existing[0]?.id
    }))
    await this.ensureDefaultRules(scope)
    await this.audit(scope, batch.id, 'batch', batch.id, 'created', `创建对账批次 ${batch.batchCode}`)
    return batch
  }

  async createRevision(scope: ReconciliationScope, batchId: string) {
    const source = await this.getBatch(scope, batchId)
    if (source.status !== 'sealed') throw new Error('Only a sealed batch can create a revision')
    const target = await this.createBatch(scope, {
      companyCode: source.companyCode,
      companyName: source.companyName,
      fiscalYear: source.fiscalYear,
      period: source.period
    })
    const [sourceRows, masterRows, sourceFiles] = await Promise.all([
      this.invoices.find({ where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId } }),
      this.masterData.find({ where: { ...scopeWhere<ReconciliationMasterData>(scope), batchId } }),
      this.sourceFiles.find({ where: { ...scopeWhere<ReconciliationSourceFile>(scope), batchId } })
    ])
    if (sourceRows.length) {
      await this.invoices.save(sourceRows.map((row) => this.invoices.create({
        ...copyWithoutGenerated(row),
        ...scopeColumns(scope),
        batchId: target.id,
        status: 'pending',
        matchedRecordId: null,
        grossDifference: 0,
        taxDifference: 0,
        netDifference: 0
      })))
    }
    if (masterRows.length) {
      await this.masterData.save(masterRows.map((row) => this.masterData.create({
        ...copyWithoutGenerated(row),
        ...scopeColumns(scope),
        batchId: target.id
      })))
    }
    if (sourceFiles.length) {
      await this.sourceFiles.save(sourceFiles.map((row) => this.sourceFiles.create({
        ...copyWithoutGenerated(row),
        ...scopeColumns(scope),
        batchId: target.id,
        originalName: safeFileName(row.originalName),
        fileReference: row.fileReference ? {
          ...row.fileReference,
          originalName: row.fileReference.originalName
            ? safeFileName(row.fileReference.originalName)
            : safeFileName(row.originalName),
          name: row.fileReference.name
            ? safeFileName(row.fileReference.name)
            : row.fileReference.name
        } : row.fileReference
      })))
    }
    target.sourceReadiness = normalizeSourceReadiness(source.sourceReadiness)
    await this.batches.save(target)
    await this.audit(scope, target.id, 'batch', target.id, 'revision_created', `从 ${source.batchCode} 创建修订`)
    return target
  }

  async importSource(scope: ReconciliationScope, input: ImportSourceInput) {
    const batch = await this.getMutableBatch(scope, input.batchId)
    const project = await this.projects.assertBatch(scope, batch, 'edit')
    if (!project || !isProjectFile(input.fileReference, project.workspaceProjectId)) throw new Error('源文件不属于当前销售对账项目。')
    if (!input.fileAssetId) throw new Error('源文件尚未注册 FileAsset。')
    const parsed = await parseSourceWorkbook(input.buffer, input.role)
    const fileHash = createHash('sha256').update(input.buffer).digest('hex')
    const file = this.sourceFiles.create({
      ...scopeColumns(scope),
      createdById: input.actorId ?? scope.userId,
      batchId: batch.id,
      role: input.role,
      originalName: safeFileName(input.originalName),
      mimeType: input.mimeType || 'application/octet-stream',
      size: input.buffer.length,
      fileHash,
      fileReference: input.fileReference,
      fileAssetId: input.fileAssetId,
      rowCount: parsed.rows.length,
      status: 'valid'
    })

    if (parsed.kind === 'invoices') {
      const sourceType = input.role === 'sap_invoice' ? 'sap' : 'golden_tax'
      await this.invoices.delete({
        ...scopeWhere<ReconciliationInvoiceRecord>(scope),
        batchId: batch.id,
        sourceType
      })
      await this.invoices.save(parsed.rows.map((row) => this.invoices.create({
        ...scopeColumns(scope),
        createdById: input.actorId ?? scope.userId,
        batchId: batch.id,
        ...row,
        status: 'pending',
        grossDifference: 0,
        taxDifference: 0,
        netDifference: 0
      })))
    } else {
      const dataType = input.role === 'customer_master' ? 'customer' : 'material'
      await this.masterData.delete({
        ...scopeWhere<ReconciliationMasterData>(scope),
        batchId: batch.id,
        dataType
      })
      await this.masterData.save(parsed.rows.map((row) => this.masterData.create({
        ...scopeColumns(scope),
        createdById: input.actorId ?? scope.userId,
        batchId: batch.id,
        dataType,
        ...row
      })))
    }

    await this.sourceFiles.delete({
      ...scopeWhere<ReconciliationSourceFile>(scope),
      batchId: batch.id,
      role: input.role
    })
    const saved = await this.sourceFiles.save(file)
    batch.sourceReadiness = {
      ...(batch.sourceReadiness ?? cloneReadiness()),
      [input.role]: {
        ready: true,
        fileName: saved.originalName,
        rowCount: saved.rowCount,
        message: '格式校验通过'
      }
    }
    batch.status = 'draft'
    await this.batches.save(batch)
    await this.audit(
      scope,
      batch.id,
      'source_file',
      saved.id,
      'imported',
      `导入 ${sourceRoleLabel(input.role)}：${saved.originalName}`,
      { role: input.role, rowCount: saved.rowCount, fileHash }
    )
    return {
      id: saved.id,
      role: saved.role,
      fileName: saved.originalName,
      rowCount: saved.rowCount,
      status: saved.status,
      sourceReadiness: batch.sourceReadiness
    }
  }

  async validateSources(scope: ReconciliationScope, batchId: string) {
    const batch = await this.getMutableBatch(scope, batchId)
    batch.status = 'validating'
    await this.batches.save(batch)
    const sources = await this.sourceFiles.find({
      where: { ...scopeWhere<ReconciliationSourceFile>(scope), batchId }
    })
    const readyRoles = new Set(sources.filter((source) => source.status === 'valid').map((source) => source.role))
    const missing = (Object.keys(EMPTY_READINESS) as SourceRole[]).filter((role) => !readyRoles.has(role))
    if (missing.length) {
      batch.status = 'draft'
      await this.batches.save(batch)
      throw new Error(`Missing required source files: ${missing.map(sourceRoleLabel).join(', ')}`)
    }
    const [sapCount, goldenCount] = await Promise.all([
      this.invoices.count({ where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'sap' } }),
      this.invoices.count({ where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'golden_tax' } })
    ])
    if (!sapCount || !goldenCount) {
      batch.status = 'draft'
      await this.batches.save(batch)
      throw new Error('SAP and Golden Tax sources must contain at least one invoice')
    }
    batch.status = 'draft'
    await this.batches.save(batch)
    await this.audit(scope, batchId, 'batch', batchId, 'validated', '四类源文件校验通过', {
      sapCount,
      goldenCount
    })
    return { valid: true, sapCount, goldenCount, sourceCount: sources.length }
  }

  async createRun(scope: ReconciliationScope, batchId: string) {
    await this.validateSources(scope, batchId)
    const run = await this.runs.save(this.runs.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      batchId,
      status: 'queued',
      phase: 'queued',
      progress: 0,
      execution: executionReference(scope)
    }))
    await this.audit(scope, batchId, 'run', run.id, 'queued', '对账任务已进入队列')
    return run
  }

  async attachJobId(scope: ReconciliationScope, runId: string, jobId: string) {
    const run = await this.getRun(scope, runId)
    run.jobId = jobId
    return this.runs.save(run)
  }

  async executeRun(scope: ReconciliationScope, batchId: string, runId?: string) {
    const batch = await this.getMutableBatch(scope, batchId)
    const run = runId ? await this.getRun(scope, runId) : await this.createRun(scope, batchId)
    if (run.batchId !== batchId) throw new Error('运行记录不属于当前批次。')
    run.status = 'running'
    run.phase = 'loading'
    run.progress = 10
    run.startedAt = new Date()
    batch.status = 'running'
    await Promise.all([this.runs.save(run), this.batches.save(batch)])
    try {
      const [sap, golden, customers, materials, activeRules] = await Promise.all([
        this.invoices.find({ where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'sap' } }),
        this.invoices.find({ where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'golden_tax' } }),
        this.masterData.find({ where: { ...scopeWhere<ReconciliationMasterData>(scope), batchId, dataType: 'customer' } }),
        this.masterData.find({ where: { ...scopeWhere<ReconciliationMasterData>(scope), batchId, dataType: 'material' } }),
        this.rules.find({ where: { ...scopeWhere<ReconciliationRule>(scope), status: 'active' }, order: { priority: 'ASC' } })
      ])
      run.phase = 'matching'
      run.progress = 45
      await this.runs.save(run)
      const result = computeReconciliation({
        sapRows: sap.map(matchInput),
        goldenRows: golden.map(matchInput),
        customerMaster: customers,
        materialMaster: materials,
        rules: activeRules as RuleSnapshot[]
      })
      await this.exceptions.delete({ ...scopeWhere<ReconciliationExceptionCase>(scope), batchId })
      if (result.exceptions.length) {
        await this.exceptions.save(result.exceptions.map((item) => this.exceptions.create({
          ...scopeColumns(scope),
          createdById: scope.userId,
          batchId,
          ...item,
          status: 'open'
        })))
      }
      for (const update of result.updates) {
        await this.invoices.update(
          { ...scopeWhere<ReconciliationInvoiceRecord>(scope), id: update.invoiceRecordId, batchId },
          {
            matchedRecordId: update.matchedRecordId,
            status: update.status,
            grossDifference: update.grossDifference,
            taxDifference: update.taxDifference,
            netDifference: update.netDifference,
            materialGroup: update.materialGroup,
            invoiceUser: update.invoiceUser,
            incomeType: update.incomeType
          }
        )
      }
      run.status = 'success'
      run.phase = 'completed'
      run.progress = 100
      run.metrics = {
        invoiceCount: result.totals.invoiceCount,
        exceptionCount: result.totals.exceptionCount,
        matchedCount: result.totals.matchedCount
      }
      run.finishedAt = new Date()
      batch.status = 'reviewing'
      batch.totals = result.totals
      await Promise.all([this.runs.save(run), this.batches.save(batch)])
      await this.audit(scope, batchId, 'run', run.id, 'completed', '销售对账完成，进入异常复核', result.totals)
      return { run, batch, totals: result.totals }
    } catch (error) {
      run.status = 'failed'
      run.phase = 'failed'
      run.errorMessage = safeError(error)
      run.finishedAt = new Date()
      batch.status = 'failed'
      await Promise.all([this.runs.save(run), this.batches.save(batch)])
      await this.audit(scope, batchId, 'run', run.id, 'failed', '销售对账失败', { error: safeError(error) })
      throw error
    }
  }

  async saveInvoiceDrafts(
    scope: ReconciliationScope,
    batchId: string,
    changes: InvoiceDraftChange[],
    changeSummary: string
  ) {
    await this.getMutableBatch(scope, batchId)
    if (!changeSummary.trim()) throw new Error('changeSummary is required')
    const ids = changes.map((change) => change.id)
    const rows = await this.invoices.find({
      where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, id: In(ids), sourceType: 'sap' }
    })
    if (rows.length !== ids.length) throw new Error('One or more invoice rows are not available in this batch')
    const changesById = new Map(changes.map((change) => [change.id, change]))
    for (const row of rows) {
      const change = changesById.get(row.id)
      if (!change) continue
      if (row.rowVersion !== change.baseRevision) throw new Error(`Invoice ${row.invoiceNo} has changed; refresh before saving`)
      row.materialGroup = change.materialGroup?.trim() || null
      row.invoiceUser = change.invoiceUser?.trim() || null
      row.incomeType = change.incomeType?.trim() || null
    }
    const saved = await this.invoices.save(rows)
    await this.audit(scope, batchId, 'invoice_record', batchId, 'drafts_saved', changeSummary, {
      changedIds: saved.map((row) => row.id)
    })
    return saved.map(invoiceDto)
  }

  async submitExceptionReview(
    scope: ReconciliationScope,
    batchId: string,
    exceptionId: string,
    input: { decision: ReviewDecision; ownerId?: string; reviewNote: string; changeSummary: string }
  ) {
    await this.getMutableBatch(scope, batchId)
    const item = await this.exceptions.findOne({
      where: { ...scopeWhere<ReconciliationExceptionCase>(scope), batchId, id: exceptionId }
    })
    if (!item) throw new Error('Exception is not available in this batch')
    const fromStatus = item.status
    item.decision = input.decision
    item.ownerId = input.ownerId?.trim() || scope.userId
    item.reviewNote = input.reviewNote.trim()
    item.status = 'resolved'
    item.reviewedAt = new Date()
    await this.exceptions.save(item)
    await this.reviewActions.save(this.reviewActions.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      exceptionId: item.id,
      action: input.decision,
      fromStatus,
      toStatus: 'resolved',
      changeSummary: input.changeSummary.trim()
    }))
    await this.refreshBlockingCount(scope, batchId)
    await this.audit(scope, batchId, 'exception_case', item.id, 'reviewed', input.changeSummary, {
      decision: input.decision,
      ownerId: item.ownerId
    })
    return exceptionDto(item)
  }

  async upsertRule(scope: ReconciliationScope, input: {
    ruleCode: string
    name: string
    ruleType: 'matching' | 'enrichment' | 'exception'
    status: 'active' | 'paused' | 'draft'
    priority: number
    effectiveFrom?: string
    effectiveTo?: string
    conditionJson: Record<string, unknown>
    actionJson: Record<string, unknown>
    description?: string
    changeSummary: string
  }) {
    await this.projects.current(scope, 'edit')
    if (!input.changeSummary.trim()) throw new Error('changeSummary is required')
    const previous = await this.rules.find({
      where: { ...scopeWhere<ReconciliationRule>(scope), ruleCode: input.ruleCode.trim() },
      order: { version: 'DESC' },
      take: 1
    })
    if (previous[0]?.status === 'active') {
      previous[0].status = 'paused'
      await this.rules.save(previous[0])
    }
    const rule = await this.rules.save(this.rules.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      ruleCode: input.ruleCode.trim(),
      name: input.name.trim(),
      ruleType: input.ruleType,
      status: input.status,
      version: (previous[0]?.version ?? 0) + 1,
      priority: Math.trunc(input.priority),
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
      conditionJson: input.conditionJson,
      actionJson: input.actionJson,
      description: input.description?.trim()
    }))
    return ruleDto(rule)
  }

  async setRuleStatus(
    scope: ReconciliationScope,
    ruleId: string,
    status: 'active' | 'paused',
    changeSummary: string
  ) {
    const rule = await this.rules.findOne({ where: { ...scopeWhere<ReconciliationRule>(scope), id: ruleId } })
    if (!rule) throw new Error('Rule is not available')
    return this.upsertRule(scope, {
      ruleCode: rule.ruleCode,
      name: rule.name,
      ruleType: rule.ruleType,
      status,
      priority: rule.priority,
      effectiveFrom: rule.effectiveFrom ?? undefined,
      effectiveTo: rule.effectiveTo ?? undefined,
      conditionJson: rule.conditionJson,
      actionJson: rule.actionJson,
      description: rule.description ?? undefined,
      changeSummary
    })
  }

  async sealBatch(scope: ReconciliationScope, batchId: string, changeSummary: string) {
    const batch = await this.getMutableBatch(scope, batchId)
    if (batch.status !== 'reviewing') throw new Error('Only a reviewed batch can be sealed')
    const blocking = await this.exceptions.count({
      where: { ...scopeWhere<ReconciliationExceptionCase>(scope), batchId, severity: 'high', status: 'open' }
    })
    if (blocking) throw new Error(`${blocking} high-severity exception(s) must be resolved before sealing`)
    batch.status = 'sealed'
    batch.sealedAt = new Date()
    batch.sealedById = scope.userId
    await this.batches.save(batch)
    await this.audit(scope, batchId, 'batch', batchId, 'sealed', changeSummary)
    return batchDto(batch)
  }

  async listBatches(scope: ReconciliationScope, request: PageRequest = {}) {
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize)
    const where: FindOptionsWhere<ReconciliationBatch> = {
      ...scopeWhere<ReconciliationBatch>(scope),
      ...(request.status ? { status: request.status as ReconciliationBatch['status'] } : {}),
      ...(request.search ? { batchCode: ILike(`%${escapeLike(request.search)}%`) } : {})
    }
    const projectIds = await this.projects.readableIds(scope)
    const [items, total] = await this.batches.findAndCount({
      where: [
        { ...where, businessProjectId: In(projectIds) },
        ...(!scope.projectId ? [{ ...where, businessProjectId: IsNull() }] : [])
      ],
      order: { updatedAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: await Promise.all(items.map(async item => ({ ...batchDto(item), ...await this.projects.describeBatch(scope, item) }))), total, page, pageSize }
  }

  async getOverview(scope: ReconciliationScope, batchId: string) {
    const batch = await this.getBatch(scope, batchId)
    const [priorityExceptions, recentAudit, recentRuns] = await Promise.all([
      this.exceptions.find({
        where: { ...scopeWhere<ReconciliationExceptionCase>(scope), batchId, status: 'open' },
        order: { severity: 'ASC', createdAt: 'DESC' },
        take: 6
      }),
      this.auditEvents.find({
        where: { ...scopeWhere<ReconciliationAuditEvent>(scope), batchId },
        order: { createdAt: 'DESC' },
        take: 10
      }),
      this.runs.find({
        where: { ...scopeWhere<ReconciliationRun>(scope), batchId },
        order: { createdAt: 'DESC' },
        take: 3
      })
    ])
    return {
      batch: batchDto(batch),
      totals: batch.totals ?? { ...DEFAULT_TOTALS },
      sourceReadiness: normalizeSourceReadiness(batch.sourceReadiness),
      priorityExceptions: priorityExceptions.map(exceptionDto),
      recentAudit: recentAudit.map(auditDto),
      recentRuns: recentRuns.map(runDto)
    }
  }

  async listInvoices(scope: ReconciliationScope, batchId: string, request: PageRequest = {}) {
    await this.getBatch(scope, batchId)
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize, 100)
    const base = {
      ...scopeWhere<ReconciliationInvoiceRecord>(scope),
      batchId,
      sourceType: 'sap' as const,
      ...(request.status ? { status: request.status as ReconciliationInvoiceRecord['status'] } : {}),
      ...(request.customerCode ? { customerCode: request.customerCode } : {})
    }
    const where = request.search
      ? [
          { ...base, invoiceNo: ILike(`%${escapeLike(request.search)}%`) },
          { ...base, customerName: ILike(`%${escapeLike(request.search)}%`) },
          { ...base, materialCode: ILike(`%${escapeLike(request.search)}%`) }
        ]
      : base
    const [items, total] = await this.invoices.findAndCount({
      where,
      order: { invoiceDate: 'DESC', invoiceNo: 'ASC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map(invoiceDto), total, page, pageSize }
  }

  async listCustomerSummaries(scope: ReconciliationScope, batchId: string, request: PageRequest = {}) {
    await this.getBatch(scope, batchId)
    const rows = await this.invoices.find({
      where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'sap' },
      order: { customerCode: 'ASC' }
    })
    const golden = await this.invoices.find({
      where: { ...scopeWhere<ReconciliationInvoiceRecord>(scope), batchId, sourceType: 'golden_tax' }
    })
    const goldenById = new Map(golden.map((row) => [row.id, row]))
    const aggregate = new Map<string, ReturnType<typeof emptyCustomerSummary>>()
    for (const row of rows) {
      const key = row.customerCode || 'UNASSIGNED'
      const summary = aggregate.get(key) ?? emptyCustomerSummary(key, row.customerName)
      const matched = row.matchedRecordId ? goldenById.get(row.matchedRecordId) : undefined
      summary.invoiceCount += 1
      summary.sapGross = roundMoney(summary.sapGross + row.grossAmount)
      summary.sapTax = roundMoney(summary.sapTax + row.taxAmount)
      summary.sapNet = roundMoney(summary.sapNet + row.netAmount)
      summary.goldenGross = roundMoney(summary.goldenGross + (matched?.grossAmount ?? 0))
      summary.goldenTax = roundMoney(summary.goldenTax + (matched?.taxAmount ?? 0))
      summary.goldenNet = roundMoney(summary.goldenNet + (matched?.netAmount ?? 0))
      aggregate.set(key, summary)
    }
    const filtered = [...aggregate.values()]
      .map((item) => ({
        ...item,
        grossDifference: roundMoney(item.sapGross - item.goldenGross),
        taxDifference: roundMoney(item.sapTax - item.goldenTax),
        netDifference: roundMoney(item.sapNet - item.goldenNet)
      }))
      .filter((item) => !request.search || `${item.customerCode} ${item.customerName}`.toLowerCase().includes(request.search.toLowerCase()))
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize, 100)
    return {
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      total: filtered.length,
      page,
      pageSize
    }
  }

  async listExceptions(scope: ReconciliationScope, batchId: string, request: PageRequest = {}) {
    await this.getBatch(scope, batchId)
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize, 100)
    const base = {
      ...scopeWhere<ReconciliationExceptionCase>(scope),
      batchId,
      ...(request.status ? { status: request.status as ReconciliationExceptionCase['status'] } : {}),
      ...(request.severity ? { severity: request.severity as ReconciliationExceptionCase['severity'] } : {})
    }
    const where = request.search
      ? [
          { ...base, title: ILike(`%${escapeLike(request.search)}%`) },
          { ...base, reason: ILike(`%${escapeLike(request.search)}%`) }
        ]
      : base
    const [items, total] = await this.exceptions.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map(exceptionDto), total, page, pageSize }
  }

  async listRules(scope: ReconciliationScope, request: PageRequest = {}) {
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize, 100)
    const where = request.search
      ? [
          { ...scopeWhere<ReconciliationRule>(scope), name: ILike(`%${escapeLike(request.search)}%`) },
          { ...scopeWhere<ReconciliationRule>(scope), ruleCode: ILike(`%${escapeLike(request.search)}%`) }
        ]
      : scopeWhere<ReconciliationRule>(scope)
    const [items, total] = await this.rules.findAndCount({
      where,
      order: { priority: 'ASC', version: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map(ruleDto), total, page, pageSize }
  }

  async listRuns(scope: ReconciliationScope, batchId: string, request: PageRequest = {}) {
    await this.getBatch(scope, batchId)
    const page = normalizePage(request.page)
    const pageSize = normalizePageSize(request.pageSize, 100)
    const [items, total] = await this.runs.findAndCount({
      where: { ...scopeWhere<ReconciliationRun>(scope), batchId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map(runDto), total, page, pageSize }
  }

  async getRunStatus(scope: ReconciliationScope, runId: string) {
    return runDto(await this.getRun(scope, runId))
  }

  async buildExport(scope: ReconciliationScope, batchId: string, selection: ExportSelection = {}) {
    const batch = await this.getBatch(scope, batchId)
    return buildReconciliationExport(this, this.auditEvents, scope, batch, selection)
  }

  async saveExportReference(
    scope: ReconciliationScope,
    batchId: string,
    input: { runId?: string; fileName: string; mimeType: string; size: number; reference: StoredFileReference }
  ) {
    const batch = await this.getBatch(scope, batchId)
    const project = await this.projects.assertBatch(scope, batch, 'edit')
    if (!project || !isProjectFile(input.reference, project.workspaceProjectId)) throw new Error('导出文件不属于当前销售对账项目。')
    if (input.runId && (await this.getRun(scope, input.runId)).batchId !== batchId) throw new Error('运行记录不属于当前批次。')
    const artifact = await this.exports.save(this.exports.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      batchId,
      runId: input.runId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      size: input.size,
      fileReference: input.reference
    }))
    await this.audit(scope, batchId, 'export_artifact', artifact.id, 'exported', `生成对账导出 ${artifact.fileName}`)
    return artifact
  }

  async getExport(scope: ReconciliationScope, exportId: string) {
    const artifact = await this.exports.findOne({
      where: { ...scopeWhere<ReconciliationExportArtifact>(scope), id: exportId }
    })
    if (!artifact) throw new Error('Export is not available')
    await this.getBatch(scope, artifact.batchId)
    return artifact
  }

  async getSourceFile(scope: ReconciliationScope, sourceId: string) {
    const source = await this.sourceFiles.findOne({
      where: { ...scopeWhere<ReconciliationSourceFile>(scope), id: sourceId }
    })
    if (!source?.fileReference) throw new Error('Source file reference is not available')
    await this.getBatch(scope, source.batchId)
    return source
  }

  async projectScope(scope: ReconciliationScope, batchId: string): Promise<ReconciliationScope> {
    const project = await this.projects.assertBatch(scope, await this.getBatch(scope, batchId), 'edit')
    if (!project) throw new Error('请先关联销售对账项目。')
    return { ...scope, projectId: project.workspaceProjectId }
  }

  async currentBatch(scope: ReconciliationScope) {
    const project = await this.projects.current(scope)
    const batch = await this.batches.findOne({ where: { ...scopeWhere<ReconciliationBatch>(scope), businessProjectId: project.id }, order: { revisionNo: 'DESC' } })
    if (!batch) throw new Error('当前项目尚无对账批次，请在工作台完成创建。')
    return { ...batchDto(batch), ...await this.projects.describeBatch(scope, batch) }
  }

  async getBatch(scope: ReconciliationScope, batchId: string) {
    const batch = await this.batches.findOne({
      where: { ...scopeWhere<ReconciliationBatch>(scope), id: batchId }
    })
    if (!batch) throw new Error('Reconciliation batch is not available in this scope')
    await this.projects.assertBatch(scope, batch, 'read')
    return batch
  }

  private async getMutableBatch(scope: ReconciliationScope, batchId: string) {
    const batch = await this.getBatch(scope, batchId)
    await this.projects.assertBatch(scope, batch, 'edit')
    if (batch.status === 'sealed') throw new Error('Sealed batches are immutable; create a revision first')
    return batch
  }

  private async getRun(scope: ReconciliationScope, runId: string) {
    const run = await this.runs.findOne({
      where: { ...scopeWhere<ReconciliationRun>(scope), id: runId }
    })
    if (!run) throw new Error('Reconciliation run is not available')
    await this.getBatch(scope, run.batchId)
    return run
  }

  private async ensureDefaultRules(scope: ReconciliationScope) {
    const count = await this.rules.count({ where: scopeWhere<ReconciliationRule>(scope) })
    if (count) return
    await this.rules.save([
      this.rules.create({
        ...scopeColumns(scope),
        createdById: scope.userId,
        ruleCode: 'MATCH_GROSS_TOLERANCE',
        name: '金额匹配容差',
        ruleType: 'matching',
        status: 'active',
        version: 1,
        priority: 10,
        conditionJson: { metric: 'grossAmount' },
        actionJson: { tolerance: 0.01 },
        description: 'SAP 与金税价税合计允许 0.01 元舍入差异。'
      }),
      this.rules.create({
        ...scopeColumns(scope),
        createdById: scope.userId,
        ruleCode: 'ENRICH_PRODUCT_INCOME',
        name: '成品收入类型映射',
        ruleType: 'enrichment',
        status: 'active',
        version: 1,
        priority: 20,
        conditionJson: { field: 'materialGroup', equals: '成品' },
        actionJson: { targetField: 'incomeType', value: '主营业务收入' },
        description: '物料组为成品时补全收入类型。'
      }),
      this.rules.create({
        ...scopeColumns(scope),
        createdById: scope.userId,
        ruleCode: 'BLOCK_HIGH_EXCEPTION',
        name: '高风险异常阻断封账',
        ruleType: 'exception',
        status: 'active',
        version: 1,
        priority: 30,
        conditionJson: { severity: 'high', status: 'open' },
        actionJson: { blockSeal: true },
        description: '存在未解决高风险异常时禁止封账。'
      })
    ])
  }

  private async refreshBlockingCount(scope: ReconciliationScope, batchId: string) {
    const batch = await this.getBatch(scope, batchId)
    const [open, blocking] = await Promise.all([
      this.exceptions.count({ where: { ...scopeWhere<ReconciliationExceptionCase>(scope), batchId, status: 'open' } }),
      this.exceptions.count({
        where: { ...scopeWhere<ReconciliationExceptionCase>(scope), batchId, status: 'open', severity: 'high' }
      })
    ])
    batch.totals = {
      ...(batch.totals ?? DEFAULT_TOTALS),
      exceptionCount: open,
      blockingCount: blocking
    }
    await this.batches.save(batch)
  }

  private async audit(
    scope: ReconciliationScope,
    batchId: string,
    entityType: string,
    entityId: string,
    action: string,
    summary: string,
    detail?: Record<string, unknown>
  ) {
    await this.auditEvents.save(this.auditEvents.create({
      ...scopeColumns(scope),
      createdById: scope.userId,
      batchId,
      entityType,
      entityId,
      action,
      summary,
      detail,
      execution: executionReference(scope)
    }))
  }
}

function emptyCustomerSummary(customerCode: string, customerName?: string | null) {
  return {
    customerCode,
    customerName: customerName ?? '',
    invoiceCount: 0,
    sapGross: 0,
    sapTax: 0,
    sapNet: 0,
    goldenGross: 0,
    goldenTax: 0,
    goldenNet: 0
  }
}

function matchInput(row: ReconciliationInvoiceRecord) {
  return {
    id: row.id,
    businessKey: row.businessKey,
    sourceType: row.sourceType,
    invoiceNo: row.invoiceNo,
    referenceInvoiceNo: row.referenceInvoiceNo ?? undefined,
    customerCode: row.customerCode ?? undefined,
    customerName: row.customerName ?? undefined,
    customerTaxNo: row.customerTaxNo ?? undefined,
    invoiceDate: row.invoiceDate ?? undefined,
    currency: row.currency,
    materialCode: row.materialCode ?? undefined,
    materialName: row.materialName ?? undefined,
    quantity: row.quantity ?? undefined,
    grossAmount: row.grossAmount,
    taxAmount: row.taxAmount,
    netAmount: row.netAmount,
    materialGroup: row.materialGroup ?? undefined,
    invoiceUser: row.invoiceUser ?? undefined,
    incomeType: row.incomeType ?? undefined
  }
}

function requirePeriod(year: number, period: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new Error('Fiscal year is invalid')
  if (!Number.isInteger(period) || period < 1 || period > 12) throw new Error('Period must be between 1 and 12')
}

import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { DrawingSourceDocument } from '../drawing-material/drawing-material.entities'
import {
  QuickQuotationProject,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import { QuickQuotationFactService } from './quick-quotation-fact.service'
import {
  scopeEntity,
  scopeWhere,
  toSourceDto
} from './quick-quotation-project.helpers'
import { QuickQuotationSourceIntakeService } from './quick-quotation-source-intake.service'
import type {
  ConfigurationFactDto,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto
} from './quick-quotation.types'

const SQL_NULL = null as unknown as undefined

export type QuickQuotationDrawingLinkMode = 'legacy' | 'autonomous'

@Injectable()
export class QuickQuotationDrawingLinkService {
  constructor(
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>,
    @InjectRepository(QuickQuotationSourceDocument)
    private readonly sourceRepository: Repository<QuickQuotationSourceDocument>,
    @InjectRepository(DrawingSourceDocument)
    private readonly drawingDocumentRepository: Repository<DrawingSourceDocument>,
    private readonly sourceIntakeService: QuickQuotationSourceIntakeService,
    private readonly factService: QuickQuotationFactService
  ) {}

  async linkDrawing(
    scope: QuickQuotationScope,
    projectId: string,
    drawingDocumentId: string,
    mode: QuickQuotationDrawingLinkMode
  ): Promise<{ source: QuickQuotationSourceDocumentDto; importedFacts: ConfigurationFactDto[] }> {
    const project = await this.requireEditableProject(scope, projectId)
    const drawing = await this.drawingDocumentRepository.findOne({
      where: { ...scopeWhere(scope), id: drawingDocumentId }
    })
    if (!drawing) throw new Error('Drawing document was not found')
    let source = await this.sourceRepository.findOne({
      where: { ...scopeWhere(scope), projectId, drawingDocumentId }
    })
    const sourceWasCreated = !source
    const drawingReady = ['validated', 'needs_review'].includes(drawing.status)
    const drawingFailed = ['failed', 'skipped', 'unsupported'].includes(drawing.status)
    const sourceStatus = mode === 'autonomous'
      ? drawingReady ? 'ready' : drawingFailed ? 'failed' : 'processing'
      : drawing.latestRunId ? 'ready' : 'processing'
    if (!source) {
      source = await this.sourceRepository.save(this.sourceRepository.create({
        ...scopeEntity(scope),
        projectId,
        type: 'drawing',
        name: drawing.fileName,
        drawingDocumentId,
        file: drawing.fileRef,
        status: sourceStatus,
        errorCode: mode === 'autonomous' && drawingFailed ? `drawing_${drawing.status}` : undefined,
        errorMessage: mode === 'autonomous' && drawingFailed
          ? `Drawing extraction ended with status ${drawing.status}.`
          : undefined
      }))
    } else if (
      (mode === 'autonomous' && source.status !== sourceStatus)
      || (mode === 'legacy' && drawing.latestRunId && source.status !== 'ready')
    ) {
      source.status = sourceStatus
      source.errorCode = mode === 'autonomous' && drawingFailed ? `drawing_${drawing.status}` : SQL_NULL
      source.errorMessage = mode === 'autonomous' && drawingFailed
        ? `Drawing extraction ended with status ${drawing.status}.`
        : SQL_NULL
      source = await this.sourceRepository.save(source)
    }
    const importedFacts = mode === 'legacy' || drawingReady
      ? await this.sourceIntakeService.importDrawingFacts(
          scope,
          projectId,
          project.superBomVersionId,
          drawing
        )
      : []
    if (sourceWasCreated && !importedFacts.length) await this.factService.invalidateProject(scope, projectId)
    return { source: toSourceDto(source), importedFacts }
  }

  private async requireEditableProject(scope: QuickQuotationScope, projectId: string) {
    const project = await this.projectRepository.findOne({ where: { ...scopeWhere(scope), id: projectId } })
    if (!project) throw new Error('Quick quotation project was not found')
    if (project.status === 'closed') throw new Error('Closed quick quotation projects cannot be edited')
    return project
  }
}

import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import type { Repository } from 'typeorm'
import {
  ResourceCardActionProvider,
  type IResourceCardActionHandler,
  type IResourceCardActionProvider,
  type ResourceCardActionContext,
  type ResourceCardActionResult
} from '@xpert-ai/plugin-sdk'
import { Evidence } from './activity.entity.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import { observation, actionProvider, offer, type Operation } from './observation-actions.js'
import { observationReference } from './observation-reference.js'
import { scopeSchema } from './schemas.js'
import { PROVIDER, VIEW } from '../workbench.js'

/** The platform publishes a review request. Resolving its evidence cannot sign or post a journal. */
@Injectable()
@ResourceCardActionProvider(actionProvider)
export class FinanceCardActions implements IResourceCardActionProvider {
  readonly resources = [observation]
  readonly actions = {
    refresh: this.handler('refresh'),
    quote: this.handler('quote'),
    review: this.handler('review'),
    confirm: this.handler('confirm')
  }

  constructor(
    @InjectRepository(Evidence) private readonly evidence: Pick<Repository<Evidence>, 'findOneBy'>,
    @InjectRepository(FinanceLedgerEntity) private readonly ledgers: Pick<Repository<FinanceLedgerEntity>, 'findOneBy'>
  ) {}

  private handler(operation: Operation): IResourceCardActionHandler {
    return {
      id: offer(operation).id,
      execute: (context) => this.execute(operation, context)
    }
  }

  private async execute(operation: Operation, context: ResourceCardActionContext): Promise<ResourceCardActionResult> {
    const { principal, card, request, signal } = context
    const respond = (outcome: ResourceCardActionResult['outcome']): ResourceCardActionResult => ({
      protocolVersion: 1,
      actionId: request.actionId,
      idempotencyKey: request.idempotencyKey,
      outcome,
      retryable: false,
      messageKey: 'resourceCard.actions.' + outcome
    })
    const scope = scopeSchema.safeParse(principal)
    if (
      !scope.success ||
      request.actionId !== offer(operation).id ||
      card.resource.namespace !== observation.namespace ||
      card.resource.type !== observation.type ||
      card.open.target !== 'workbench.view' ||
      card.open.viewKey !== PROVIDER + '__' + VIEW ||
      card.open.selectionId !== card.resource.id ||
      !card.actions?.some((a) => a.id === request.actionId && a.enabled !== false)
    )
      return respond('forbidden')

    signal.throwIfAborted()
    const row = await this.evidence.findOneBy({ ...scope.data, id: card.resource.id })
    if (!row || !row.conversation || !row.execution) return respond('forbidden')
    signal.throwIfAborted()
    const ledger = await this.ledgers.findOneBy({ ...scope.data, bookId: row.bookId })
    signal.throwIfAborted()
    if (!ledger) return respond('forbidden')
    if (
      ledger.revision !== ledger.book.revision ||
      ledger.revision !== card.revision ||
      (operation !== 'refresh' && request.expectedRevision !== ledger.revision)
    )
      return respond('stale')
    const text = observationReference(row, ledger.book, request.locale)
    if (!text) return respond('stale')
    return {
      ...respond('success'),
      revision: ledger.revision,
      data: operation === 'refresh' ? {} : { text }
    }
  }
}

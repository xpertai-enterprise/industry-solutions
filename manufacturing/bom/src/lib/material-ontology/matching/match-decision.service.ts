import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import type { MaterialLlmJudgement, MaterialScope } from '../contracts'
import {
  MaterialAuditEvent,
  MaterialMatchCandidate,
  MaterialMatchJudgement,
  MaterialMatchRun
} from '../entities'
import { requireId, scopeEntity, scopeWhere } from '../master/canonical-material.service'

@Injectable()
export class MatchDecisionService {
  constructor(
    @InjectRepository(MaterialMatchRun)
    private readonly runRepository: Repository<MaterialMatchRun>,
    @InjectRepository(MaterialMatchCandidate)
    private readonly candidateRepository: Repository<MaterialMatchCandidate>,
    @InjectRepository(MaterialMatchJudgement)
    private readonly decisionRepository: Repository<MaterialMatchJudgement>,
    @InjectRepository(MaterialAuditEvent)
    private readonly auditRepository: Repository<MaterialAuditEvent>
  ) {}

  async submitAgentJudgement(
    scope: MaterialScope,
    matchRunId: string,
    baseRevision: number,
    judgement: MaterialLlmJudgement
  ) {
    const { run, candidate } = await this.requireCandidate(scope, matchRunId, judgement.candidateMaterialId)
    if (run.revision !== baseRevision) throw new Error('Material match run revision is stale')
    if (!candidate.hardFilterPassed) throw new Error('A candidate with a hard-filter conflict cannot be judged')
    validateJudgementReferences(candidate, judgement)
    const existing = await this.decisionRepository.findOne({
      where: { ...scopeWhere(scope), matchRunId, candidateMaterialId: judgement.candidateMaterialId }
    })
    const decision = existing ?? this.decisionRepository.create({
      ...scopeEntity(scope),
      matchRunId,
      candidateMaterialId: judgement.candidateMaterialId
    })
    Object.assign(decision, {
      relationType: judgement.relationType,
      confidence: judgement.confidence,
      status: 'agent_proposed',
      matchedAttributeCodes: uniqueStrings(judgement.matchedAttributeCodes),
      conflictingAttributeCodes: uniqueStrings(judgement.conflictingAttributeCodes),
      missingCriticalAttributeCodes: uniqueStrings(judgement.missingCriticalAttributeCodes),
      rationale: judgement.rationale.trim(),
      baseRevision,
      candidateRevision: candidate.candidateRevision,
      revision: (existing?.revision ?? 0) + 1
    } satisfies Partial<MaterialMatchJudgement>)
    const saved = await this.decisionRepository.save(decision)
    await this.audit(scope, requireId(saved.id, 'material match decision'), 'agent_judgement_submitted', {
      matchRunId,
      candidateMaterialId: judgement.candidateMaterialId,
      relationType: judgement.relationType,
      confidence: judgement.confidence
    }, baseRevision, saved.revision)
    return saved
  }

  private async requireCandidate(scope: MaterialScope, matchRunId: string, candidateMaterialId: string) {
    const [run, candidate] = await Promise.all([
      this.runRepository.findOne({ where: { ...scopeWhere(scope), id: matchRunId } }),
      this.candidateRepository.findOne({ where: { ...scopeWhere(scope), matchRunId, candidateMaterialId } })
    ])
    if (!run) throw new Error('Material match run was not found')
    if (!candidate) throw new Error('Candidate is not part of the recalled match run')
    return { run, candidate }
  }

  private async audit(
    scope: MaterialScope,
    aggregateId: string,
    eventType: string,
    payload: Record<string, unknown>,
    baseRevision?: number,
    resultingRevision?: number
  ) {
    await this.auditRepository.save(this.auditRepository.create({
      ...scopeEntity(scope),
      aggregateType: 'match_decision',
      aggregateId,
      eventType,
      baseRevision,
      resultingRevision,
      payload
    }))
  }
}

function validateJudgementReferences(candidate: MaterialMatchCandidate, judgement: MaterialLlmJudgement) {
  if (!Number.isFinite(judgement.confidence) || judgement.confidence < 0 || judgement.confidence > 1) {
    throw new Error('Judgement confidence must be between 0 and 1')
  }
  if (!judgement.rationale.trim()) throw new Error('Judgement rationale is required')
  const byCode = new Map(candidate.differences.map((item) => [item.attributeCode, item]))
  const all = [
    ...judgement.matchedAttributeCodes,
    ...judgement.conflictingAttributeCodes,
    ...judgement.missingCriticalAttributeCodes
  ]
  for (const code of all) if (!byCode.has(code)) throw new Error(`LLM cited an attribute outside candidate evidence: ${code}`)
  for (const code of judgement.matchedAttributeCodes) if (byCode.get(code)?.result !== 'match') throw new Error(`LLM marked non-matching attribute as matched: ${code}`)
  for (const code of judgement.conflictingAttributeCodes) if (byCode.get(code)?.result !== 'conflict') throw new Error(`LLM marked non-conflicting attribute as conflicting: ${code}`)
  for (const code of judgement.missingCriticalAttributeCodes) if (!byCode.get(code)?.result.startsWith('missing')) throw new Error(`LLM marked present attribute as missing: ${code}`)
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((item) => item.trim()).filter(Boolean))]
}

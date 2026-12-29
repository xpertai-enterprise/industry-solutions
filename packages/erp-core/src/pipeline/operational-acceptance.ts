import { z } from 'zod'
import { erpContractRefSchema, erpIdSchema, erpRevisionSchema, erpTimestampSchema } from '../ids.js'
import { erpScopeSchema } from '../scope.js'
import { ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION } from '../version.js'

export const erpPipelineOperationalActionSchema = z.enum([
  'configure',
  'start',
  'approve',
  'reject',
  'fail',
  'retry',
  'cancel',
  'next_round',
])
export type ErpPipelineOperationalAction = z.infer<typeof erpPipelineOperationalActionSchema>

export const erpPipelineOperationalStateSchema = z.enum([
  'unconfigured',
  'configured',
  'running',
  'approved',
  'rejected',
  'failed',
  'cancelled',
])
export type ErpPipelineOperationalState = z.infer<typeof erpPipelineOperationalStateSchema>

export const erpPipelineOperationalAcceptanceIssueCodeSchema = z.enum([
  'invalid_transition',
  'round_mismatch',
  'generation_not_incremented',
  'attempt_not_incremented',
  'unexpected_attempt',
  'expected_state_mismatch',
])
export type ErpPipelineOperationalAcceptanceIssueCode = z.infer<typeof erpPipelineOperationalAcceptanceIssueCodeSchema>

export const erpPipelineOperationalActionEventSchema = z
  .object({
    action: erpPipelineOperationalActionSchema,
    roundId: erpIdSchema,
    generation: erpRevisionSchema,
    attempt: erpRevisionSchema,
    receiptId: erpIdSchema.optional(),
    idempotencyKey: z.string().trim().min(1).max(512).optional(),
    observedAt: erpTimestampSchema,
  })
  .strict()

export type ErpPipelineOperationalActionEvent = z.infer<typeof erpPipelineOperationalActionEventSchema>

export const erpPipelineOperationalScenarioSchema = z
  .object({
    schemaVersion: z.literal(ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION),
    scenarioId: erpIdSchema,
    scope: erpScopeSchema,
    templateRef: erpContractRefSchema,
    expectedFinalState: erpPipelineOperationalStateSchema,
    actions: z.array(erpPipelineOperationalActionEventSchema).min(1),
  })
  .strict()

export type ErpPipelineOperationalScenario = z.infer<typeof erpPipelineOperationalScenarioSchema>
export type ErpPipelineOperationalScenarioInput = z.input<typeof erpPipelineOperationalScenarioSchema>

export const erpPipelineOperationalStepSchema = z
  .object({
    sequence: z.number().int().nonnegative(),
    action: erpPipelineOperationalActionSchema,
    roundId: erpIdSchema,
    generation: erpRevisionSchema,
    attempt: erpRevisionSchema,
    stateBefore: erpPipelineOperationalStateSchema,
    stateAfter: erpPipelineOperationalStateSchema,
    status: z.enum(['passed', 'blocked']),
    issueCode: erpPipelineOperationalAcceptanceIssueCodeSchema.optional(),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict()

export type ErpPipelineOperationalStep = z.infer<typeof erpPipelineOperationalStepSchema>

export const erpPipelineOperationalScenarioResultSchema = z
  .object({
    scenarioId: erpIdSchema,
    templateRef: erpContractRefSchema,
    expectedFinalState: erpPipelineOperationalStateSchema,
    finalState: erpPipelineOperationalStateSchema,
    status: z.enum(['passed', 'blocked']),
    rounds: z.array(erpIdSchema).min(1),
    steps: z.array(erpPipelineOperationalStepSchema).min(1),
    blockers: z.array(
      z
        .object({
          code: erpPipelineOperationalAcceptanceIssueCodeSchema,
          message: z.string().trim().min(1).max(1000),
        })
        .strict(),
    ),
  })
  .strict()

export type ErpPipelineOperationalScenarioResult = z.infer<typeof erpPipelineOperationalScenarioResultSchema>

export const erpPipelineOperationalAcceptanceReportSchema = z
  .object({
    schemaVersion: z.literal(ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION),
    reportId: erpIdSchema,
    generatedAt: erpTimestampSchema,
    scenarios: z.array(erpPipelineOperationalScenarioResultSchema).min(1),
    status: z.enum(['passed', 'blocked']),
  })
  .strict()

export type ErpPipelineOperationalAcceptanceReport = z.infer<typeof erpPipelineOperationalAcceptanceReportSchema>

export type ErpPipelineOperationalAcceptanceInput = {
  reportId: string
  generatedAt: string
  scenarios: readonly ErpPipelineOperationalScenarioInput[]
}

type TransitionResult = {
  state: ErpPipelineOperationalState
  issueCode?: ErpPipelineOperationalAcceptanceIssueCode
  reason: string
}

function sameRound(event: ErpPipelineOperationalActionEvent, roundId: string): boolean {
  return event.roundId === roundId
}

function transition(
  state: ErpPipelineOperationalState,
  event: ErpPipelineOperationalActionEvent,
  currentRoundId: string | undefined,
  currentGeneration: number,
  currentAttempt: number,
): TransitionResult {
  if (event.action === 'configure') {
    if (state !== 'unconfigured') return { state, issueCode: 'invalid_transition', reason: 'Only an unconfigured pipeline can be configured.' }
    if (event.attempt !== 1) return { state, issueCode: 'unexpected_attempt', reason: 'Configuration must begin at attempt 1.' }
    return { state: 'configured', reason: 'Pipeline configuration accepted.' }
  }

  if (event.action !== 'next_round' && (currentRoundId === undefined || !sameRound(event, currentRoundId))) {
    return { state, issueCode: 'round_mismatch', reason: 'The action does not use the active pipeline round.' }
  }

  switch (event.action) {
    case 'start':
      if (state !== 'configured') return { state, issueCode: 'invalid_transition', reason: 'Only a configured pipeline can start.' }
      if (event.attempt !== 1) return { state, issueCode: 'unexpected_attempt', reason: 'A new round must start at attempt 1.' }
      return { state: 'running', reason: 'Project Pipeline start accepted.' }
    case 'approve':
      if (state !== 'running') return { state, issueCode: 'invalid_transition', reason: 'Approval requires a running pipeline.' }
      return { state: 'approved', reason: 'Human approval outcome accepted.' }
    case 'reject':
      if (state !== 'running') return { state, issueCode: 'invalid_transition', reason: 'Rejection requires a running pipeline.' }
      return { state: 'rejected', reason: 'Human rejection outcome accepted.' }
    case 'fail':
      if (state !== 'running') return { state, issueCode: 'invalid_transition', reason: 'A technical failure can only be recorded for a running pipeline.' }
      return { state: 'failed', reason: 'Failure is recorded as a retryable pipeline outcome.' }
    case 'retry':
      if (state !== 'failed') return { state, issueCode: 'invalid_transition', reason: 'Retry requires a recorded failure.' }
      if (event.generation !== currentGeneration) return { state, issueCode: 'generation_not_incremented', reason: 'A technical retry stays in the same generation.' }
      if (event.attempt <= currentAttempt) return { state, issueCode: 'attempt_not_incremented', reason: 'A retry must increment the technical attempt.' }
      return { state: 'running', reason: 'Retry accepted in the same round with a higher attempt.' }
    case 'cancel':
      if (!['configured', 'running', 'failed'].includes(state)) return { state, issueCode: 'invalid_transition', reason: 'Only an active or failed pipeline can be cancelled.' }
      return { state: 'cancelled', reason: 'Cancellation outcome accepted without hiding the prior round.' }
    case 'next_round':
      if (!['rejected', 'failed', 'cancelled'].includes(state)) return { state, issueCode: 'invalid_transition', reason: 'A next round requires rejection, failure, or cancellation.' }
      if (event.roundId === currentRoundId) return { state, issueCode: 'round_mismatch', reason: 'A next round must use a new round identifier.' }
      if (event.generation <= currentGeneration) return { state, issueCode: 'generation_not_incremented', reason: 'A next round must increment the pipeline generation.' }
      if (event.attempt !== 1) return { state, issueCode: 'unexpected_attempt', reason: 'A next round must restart at attempt 1.' }
      return { state: 'configured', reason: 'A new historical round is ready to start.' }
  }
}

function evaluateScenario(input: ErpPipelineOperationalScenario): ErpPipelineOperationalScenarioResult {
  let state: ErpPipelineOperationalState = 'unconfigured'
  let roundId: string | undefined
  let generation = 0
  let attempt = 0
  const rounds: string[] = []
  const steps: ErpPipelineOperationalStep[] = []
  const blockers: Array<{ code: ErpPipelineOperationalAcceptanceIssueCode; message: string }> = []

  input.actions.forEach((rawEvent, sequence) => {
    const event = erpPipelineOperationalActionEventSchema.parse(rawEvent)
    const before = state
    const result = transition(state, event, roundId, generation, attempt)
    const passed = !result.issueCode
    steps.push({
      sequence,
      action: event.action,
      roundId: event.roundId,
      generation: event.generation,
      attempt: event.attempt,
      stateBefore: before,
      stateAfter: result.state,
      status: passed ? 'passed' : 'blocked',
      ...(result.issueCode ? { issueCode: result.issueCode } : {}),
      reason: result.reason,
    })
    if (!passed) {
      blockers.push({ code: result.issueCode!, message: result.reason })
      return
    }
    state = result.state
    if (event.action === 'configure' || event.action === 'next_round') {
      roundId = event.roundId
      generation = event.generation
      attempt = event.attempt
      if (!rounds.includes(event.roundId)) rounds.push(event.roundId)
    } else if (event.action === 'retry') {
      attempt = event.attempt
    } else {
      if (roundId === undefined) roundId = event.roundId
      generation = event.generation
      attempt = event.attempt
      if (!rounds.includes(event.roundId)) rounds.push(event.roundId)
    }
  })

  if (state !== input.expectedFinalState) {
    blockers.push({
      code: 'expected_state_mismatch',
      message: `Expected ${input.expectedFinalState}, observed ${state}.`,
    })
  }
  return erpPipelineOperationalScenarioResultSchema.parse({
    scenarioId: input.scenarioId,
    templateRef: input.templateRef,
    expectedFinalState: input.expectedFinalState,
    finalState: state,
    status: blockers.length === 0 ? 'passed' : 'blocked',
    rounds: rounds.length > 0 ? rounds : [input.actions[0].roundId],
    steps,
    blockers,
  })
}

/**
 * Evaluates a human-readable operational acceptance matrix without invoking a
 * scheduler or a Plugin. It records the expected Project Pipeline outcomes,
 * round boundaries, generation, and technical attempts for later evidence.
 */
export function buildErpPipelineOperationalAcceptanceReport(
  input: ErpPipelineOperationalAcceptanceInput,
): ErpPipelineOperationalAcceptanceReport {
  const scenarios = input.scenarios.map((scenario) => erpPipelineOperationalScenarioSchema.parse(scenario))
  const results = scenarios.map(evaluateScenario)
  return erpPipelineOperationalAcceptanceReportSchema.parse({
    schemaVersion: ERP_PIPELINE_OPERATIONAL_ACCEPTANCE_SCHEMA_VERSION,
    reportId: input.reportId,
    generatedAt: input.generatedAt,
    scenarios: results,
    status: results.every((result) => result.status === 'passed') ? 'passed' : 'blocked',
  })
}

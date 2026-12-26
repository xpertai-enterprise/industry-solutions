import { ToolMessage } from '@langchain/core/messages'
import { tool } from '@langchain/core/tools'
import { HttpException, ForbiddenException } from '@nestjs/common'
import { z } from 'zod'
import { changeSummary, displayFields } from '../tool-display.js'
import type { FinanceRole } from '../roles.js'
import type { ReadingContext } from '../platform/evidence.js'
import { monthCloseToolName, type AppointmentScope, type MonthCloseService } from './service.js'
import { digest, submission, targetSchema } from './facts.js'

const params = z
  .object({
    op: z.enum(['read', 'submit', 'start']),
    period: targetSchema.shape.periodId.optional(),
    result: submission.optional(),
    changeSummary: changeSummary.optional().describe('仅 submit 和 start 必填，read 省略。' + changeSummary.description)
  })
  .strict()
const titles = {
  read: { zh_Hans: '查询月结任务', en_US: 'Review month-end task' },
  submit: { zh_Hans: '提交月结核查结果', en_US: 'Submit month-end findings' },
  start: { zh_Hans: '启动月结流程', en_US: 'Start month-end close' }
}
const operation = params.pick({ op: true }).strip()

export function monthCloseTool(
  role: FinanceRole,
  service: MonthCloseService,
  context: ReadingContext,
  authorize: (operation: string) => Promise<AppointmentScope>,
  mode: 'task' | 'followUp' | 'start' = 'task'
) {
  const start = (role === 'director' || role === 'solo') && mode === 'start'
  const schema = start
    ? params
        .omit({ result: true })
        .extend({
          op: z.enum(['start']),
          period: targetSchema.shape.periodId,
          changeSummary: changeSummary.optional().describe('启动月结必填。' + changeSummary.description)
        })
    : params.extend({
        op: z.enum(['read', 'submit']),
        changeSummary: changeSummary.optional().describe('仅 submit 必填，read 省略。' + changeSummary.description)
      })
  const name = monthCloseToolName(role)
  return tool(
    async ({ changeSummary: summary, ...input }: z.infer<typeof params>, config) => {
      const reject = (failure: { ok: false; code: string; executed: false | 'unknown'; message: string }) => {
        const content = JSON.stringify(failure)
        const id = config.toolCall?.id
        return id ? new ToolMessage({ name, tool_call_id: id, status: 'error', content }) : content
      }
      const writes = input.op !== 'read'
      if (writes !== (summary !== undefined))
        return reject({
          ok: false,
          code: 'INVALID_INPUT',
          executed: false,
          message: writes ? '请提供本次写入的 changeSummary。' : '读取月结任务时请省略 changeSummary。'
        })
      let issued = false
      try {
        const identity = await authorize(input.op)
        if (input.op === 'start') {
          if (!start || (await service.isFollowUp(context))) throw new ForbiddenException('FOLLOW_UP_READ_SUBMIT_ONLY')
          if (
            (role !== 'director' && role !== 'solo') ||
            !context.projectId ||
            !context.xpertId ||
            !input.period ||
            input.result
          )
            throw new ForbiddenException('EXPLICIT_PROJECT_AND_MONTH_REQUIRED')
          const { appointmentId, ...actor } = identity
          const b = await service.project.projectBook(actor, context.projectId)
          // Network retries of one user turn reuse the same trigger even if the first reply was lost.
          const turn = context.inputMessageId ?? context.executionId
          if (!turn) throw new ForbiddenException('START_TURN_REQUIRED')
          const key = digest([actor, context.projectId, turn, input.period])
          const triggerKey = [
            key.slice(0, 8),
            key.slice(8, 12),
            '8' + key.slice(13, 16),
            'a' + key.slice(17, 20),
            key.slice(20, 32)
          ].join('-')
          issued = true
          const progress = await service.project.start(
            actor,
            context.xpertId,
            {
              entityId: b.entityId,
              bookId: b.id,
              periodId: input.period,
              triggerKey
            },
            appointmentId
          )
          return JSON.stringify({
            ok: true,
            period: input.period,
            located: !!progress.instanceId,
            message: '请在当前项目的月结待办中查看进度，审批需由真人办理。'
          })
        }
        if ((input.op === 'submit') !== !!input.result)
          return reject({
            ok: false,
            code: 'INVALID_INPUT',
            executed: false,
            message: 'read 可带当前期间，submit 需要 result。'
          })
        issued = true
        const data = await service.task(role, context, identity, input.result, input.period)
        return JSON.stringify({ ok: true, ...data })
      } catch (error) {
        const known = error instanceof HttpException && error.getStatus() < 500
        const code =
          known && /^[A-Z_]+$/.test(error.message)
            ? error.message
            : error instanceof z.ZodError
              ? 'INVALID_MONTH_CLOSE_INPUT'
              : known
                ? 'MONTH_CLOSE_DENIED'
                : 'MONTH_CLOSE_UNAVAILABLE'
        const unknown = issued && writes && !known
        return reject({
          ok: false,
          code,
          executed: unknown ? 'unknown' : false,
          message: unknown
            ? '保存结果未知。先在本任务读取状态或请经办人核实，不可自动重放。'
            : code === 'MANAGED_TASK_REQUIRED'
              ? '当前没有匹配的受管工作项，未执行。仅在本人的受管任务中读取或交付。'
              : code === 'USE_STRUCTURED_AMOUNTS_ONLY'
                ? '正文只写简短判断，数字由系统生成，金额可在 amounts 按分提交。'
                : code === 'AMOUNT_MISMATCH'
                  ? '金额与账簿复算不一致，请核对 read 返回的分值。'
                  : code === 'INVALID_OR_STALE_BASIS'
                    ? '提交依据不匹配。sources 只能取 read.facts.sources，blockers 只能取其中同时出现在 read.facts.blocking 的值。not_enabled 或未导入请写进 summary 或 followUp。'
                    : code === 'SIGNED_REPORT_HANDOFF_INCOMPLETE'
                      ? '签发后交付不完整。分析必须在 sources 中包含 signed_report 并填写 risk、followUp。经营简报还必须包含 analysis 并填写 decision。'
                      : '请检查本次任务、岗位任职、账簿权限、项目选员和交付依据。只能在对应受管节点提交。'
        })
      }
    },
    {
      ...displayFields(monthCloseToolName(role), { zh_Hans: '月结任务', en_US: 'Month-end task' }, (input) => {
        const result = operation.safeParse(input)
        return result.success ? titles[result.data.op] : undefined
      }),
      schema,
      description: start
        ? '仅在用户明确要求发起当前项目的月结时使用 start，提供 period（YYYY-MM）和 changeSummary。询问进度不可启动。'
        : mode === 'followUp'
          ? '月结整改专用。read 只读取本次问题和证据，submit 加 changeSummary 和 result 留下跟进意见。result.sources 引用 read.facts.sources，包含 voucher_status。summary 写判断，followUp 写待核事项，正文不写数字或姓名。仅需升级时带 decision=escalate。不能启动月结、制证、审批或记账。'
          : 'read 只读取该受管任务和授权证据。submit 加 result 保存本步核对建议，不能审批、记账、关账或签发。' +
            'read 成功后必须调用一次 submit 才算交付。result.summary 简短判断，sources 取自 read.facts.sources，blockers 只能填 read.facts.blocking 中同时属于 sources 的实际阻塞项。not_enabled、未导入或待补资料写入 summary 或 followUp，不要自行扩展 blockers。' +
            '正文不写数字、链接、个人信息，金额由系统计算，可用 amounts 传 read 的整数分值。核对结转须引 transfer_entries。' +
            '分析与简报须引 signed_report，填写 risk 和 followUp，简报另引 analysis 并填写 decision。'
    }
  )
}

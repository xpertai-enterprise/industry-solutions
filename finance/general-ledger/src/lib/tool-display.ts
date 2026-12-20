import type { ToolDisplayDeclaration } from '@xpert-ai/contracts'
import { z } from 'zod'

// The host resolves a public, operation-specific title first and uses toolName before
// inputs are available (including validation failures). Neither changes the call identity.
export function displayFields(
  name: string,
  title: { zh_Hans: string; en_US: string },
  resolve: ToolDisplayDeclaration['title'] = () => title
) {
  const toolDisplay: ToolDisplayDeclaration = { tool: name, title: resolve }
  return { name, metadata: { toolName: title, toolDisplay } }
}

export const changeSummary = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[^\r\n]+$/)
  .describe('用用户语言简述本次拟执行的动作和业务目的。单行，不含人员、账号、内部标识或敏感明细，不预先声称成功。')

import { z } from 'zod'
import type { Book, Locale, Statement } from './types.js'

export const roles = ['prepare', 'cashier', 'review', 'post', 'sign', 'viewer'] as const
export type MemberRole = (typeof roles)[number]
const rightsSchema = z
  .object({
    originals: z.boolean(),
    export: z.boolean(),
    payroll: z.enum(['none', 'all', 'employee']),
    employee: z
      .string()
      .max(60)
      .regex(/^[A-Z0-9-]*$/)
  })
  .strict()
export type Rights = z.infer<typeof rightsSchema>
export type Membership = { code: string; role: MemberRole; expires: string; rights?: Rights }
export type Team = {
  members: Membership[]
  rights?: Rights
  as?: MemberRole
  reports?: { month: string; statement: Statement }[]
}
export const accessSchema = z
  .object({
    type: z.literal('access'),
    code: z.string().regex(/^[a-f0-9]{32}$/),
    role: z.enum([...roles, 'revoke']),
    rights: rightsSchema.optional(),
    expires: z.string().max(10)
  })
  .strict()
export type AccessCommand = z.infer<typeof accessSchema>

/** Only the authenticated owner may dispatch this command in an explicitly shared book. */
export function grantAccess(book: Book, cmd: AccessCommand, locale: Locale) {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const parsed = accessSchema.safeParse(cmd)
  if (!parsed.success || !book.team || book.team.as)
    return t('请在协作账簿由管理员操作', 'Administrator access required.')
  const { code, role, expires } = parsed.data
  const others = book.team.members.filter((m) => m.code !== code)
  if (role === 'revoke') {
    if (others.length === book.team.members.length) return t('未找到该授权', 'Unknown grant.')
  } else {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(expires) ||
      !Number.isFinite(Date.parse(expires)) ||
      new Date(expires).toISOString().slice(0, 10) !== expires ||
      others.length >= 50
    )
      return t('请核对日期和成员上限', 'Check expiry and member limit.')
    const rights = parsed.data.rights
    if (
      rights &&
      ((role === 'viewer' && (rights.originals || rights.export || rights.payroll !== 'none')) ||
        (rights.payroll === 'employee'
          ? !rights.employee || !book.payroll?.employees.some((e) => e.code === rights.employee)
          : !!rights.employee))
    )
      return t('请核对授权范围及工号', 'Check employee and access scope.')
    others.push({ code, role, expires, ...(rights ? { rights } : {}) })
  }
  book.team.members = others
  return
}

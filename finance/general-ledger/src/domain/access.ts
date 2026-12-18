import { z } from 'zod'
import type { Book, Locale, Statement } from './types.js'

export const roles = ['prepare', 'cashier', 'review', 'post', 'viewer'] as const
export type MemberRole = (typeof roles)[number]
export type Membership = { code: string; role: MemberRole; expires: string }
export type Team = { members: Membership[]; as?: MemberRole; reports?: { month: string; statement: Statement }[] }
export const accessSchema = z
  .object({
    type: z.literal('access'),
    code: z.string().regex(/^[a-f0-9]{32}$/),
    role: z.enum([...roles, 'revoke']),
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
    others.push({ code, role, expires })
  }
  book.team.members = others
  return
}

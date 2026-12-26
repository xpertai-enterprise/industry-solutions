import { describe, expect, it } from 'vitest'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook } from '../simulation/fixtures.js'
import { hasValidApproval, journalBatch } from './journal.js'
import { validate } from './ledger.js'
import type { Book, Command, Draft, Voucher } from './types.js'

const periodId = '2026-10'
const prepare = 'operator-1'
const review = 'operator-2'
const post = 'operator-3'
const draft = (amount = 12345): Draft => ({
  date: '2026-10-08',
  summary: '收到项目款',
  evidence: '验收单 | A-1',
  entries: [
    { code: '1002', debit: amount, credit: 0, flow: 'sales', memo: '公司收款账户' },
    { code: '1122', debit: 0, credit: amount, aux: '青禾文化' }
  ]
})
const rows = (b: Book) => b.periods[0].vouchers
const ids = (b: Book) => rows(b).map((v) => v.id)
function commit(b: Book, command: Command, actor: string) {
  const result = execute(b, periodId, command, 'zh-CN', actor)
  if (!result.ok) throw Error(result.message)
  expect(result.book.logs[0].actor).toBe(actor)
  return result.book
}
function activated() {
  const saved = commit(
    createBook('gl', '模拟企业', '主账', false),
    { type: 'opening', entries: [], activate: false },
    prepare
  )
  return commit(saved, { type: 'opening', entries: [], activate: true }, review)
}
function soloActivated() {
  const book = createBook('solo-gl', '个人企业', '主账', false)
  book.workflowMode = 'solo'
  const saved = commit(book, { type: 'opening', entries: [], activate: false }, prepare)
  return commit(saved, { type: 'opening', entries: [], activate: true }, prepare)
}
function approved(count = 1) {
  let book = activated()
  for (let i = 0; i < count; i++) book = commit(book, { type: 'save', draft: draft() }, prepare)
  book = commit(book, { type: 'submit', ids: ids(book) }, prepare)
  return commit(book, { type: 'approve', ids: ids(book) }, review)
}
function cannotPost(book: Book) {
  const before = structuredClone(book)
  const command = { type: 'post', ids: ids(book) } as const
  expect(journalBatch(book, periodId, command, post).ok).toBe(false)
  expect(execute(book, periodId, command, 'zh-CN', post).ok).toBe(false)
  expect(book).toEqual(before)
}

describe('凭证审签和过账', () => {
  it('个人账允许同一用户自查确认并保留可验证的审计签署', () => {
    let book = soloActivated()
    book = commit(book, { type: 'save', draft: draft(), submit: true }, prepare)
    const id = ids(book)[0]
    book = commit(book, { type: 'approve', ids: [id] }, prepare)
    const voucher = rows(book)[0]
    expect(voucher.author).toBe(prepare)
    expect(voucher.reviewer).toBe(prepare)
    expect(hasValidApproval(book, book.periods[0], voucher)).toBe(true)
    expect(book.logs[0].detail).toContain('单人自查确认')
  })

  it('使用经办身份隔离制单与复核，姓名或岗位切换不能代替有效签署', () => {
    const b = commit(activated(), { type: 'save', draft: draft(), submit: true }, prepare)
    const [v] = rows(b)
    expect(v.author).toBe(prepare)
    for (const actor of [prepare, '  ' + prepare + '  ', '   ']) {
      for (const type of ['approve', 'reject'] as const)
        expect(execute(b, periodId, { type, ids: [v.id], reason: '核对原件' }, 'zh-CN', actor).ok).toBe(false)
    }
    const signed = commit(b, { type: 'approve', ids: [v.id] }, review)
    const [actual] = rows(signed)
    expect(actual.approval).toMatchObject({ revision: actual.revision, reviewer: review })
    expect(hasValidApproval(signed, signed.periods[0], actual)).toBe(true)
    const result = commit(signed, { type: 'post', ids: [v.id] }, post)
    const [posted] = rows(result)
    expect(posted).toMatchObject({ author: prepare, reviewer: review, postedBy: post, approval: actual.approval })
    expect(posted.revision).toBe(actual.revision + 1)
    expect(hasValidApproval(result, result.periods[0], posted)).toBe(true)
    const correction = commit(result, { type: 'correct', id: v.id, reason: '更正项目归属' }, 'operator-4')
    for (const fix of rows(correction).slice(1)) {
      expect(fix.author).toBe('operator-4')
      expect(fix.approval).toBeUndefined()
    }
  })

  it('退回、编辑、重送撤销旧审签，审核后的旧版本不可用于金额已变化的新稿', () => {
    const b = approved()
    const [v] = rows(b)
    const stale = v.approval!
    v.status = 'pending'
    const returned = commit(b, { type: 'reject', ids: [v.id], reason: '金额需修改' }, review)
    const r = rows(returned)[0]
    expect(r.approval).toBeUndefined()
    expect(r.reviewer).toBeUndefined()
    r.approval = stale
    r.reviewer = review
    const amended = commit(
      returned,
      { type: 'save', id: r.id, revision: r.revision, draft: draft(99900) },
      'operator-4'
    )
    const changed = rows(amended)[0]
    expect(changed.approval).toBeUndefined()
    expect(changed.reviewer).toBeUndefined()
    expect(changed.author).toBe('operator-4')
    changed.approval = stale
    const submitted = commit(amended, { type: 'submit', ids: [v.id] }, 'operator-4')
    expect(rows(submitted)[0].approval).toBeUndefined()
    const fresh = commit(submitted, { type: 'approve', ids: [v.id] }, review)
    expect(rows(fresh)[0].approval!.contentKey).not.toBe(stale.contentKey)
    rows(fresh)[0].approval = stale
    cannotPost(fresh)
  })

  it('业务内容、来源、签署与分录顺序一经改变，借贷仍平衡也不能过账', () => {
    const mutations: ((v: Voucher) => void)[] = [
      (v) => {
        v.entries[0].debit += 1
        v.entries[1].credit += 1
      },
      (v) => {
        v.entries[1].aux = '领航信息'
      },
      (v) => {
        v.entries[0].flow = 'otherIn'
      },
      (v) => {
        v.entries[0].memo = '换账户'
      },
      (v) => {
        v.entries[1].code = '1221'
      },
      (v) => {
        v.entries.reverse()
      },
      (v) => {
        v.summary += ' · 改'
      },
      (v) => {
        v.date = '2026-10-09'
      },
      (v) => {
        v.evidence = '审批单'
      },
      (v) => {
        v.source = 'R01'
      },
      (v) => {
        v.kind = 'replacement'
      },
      (v) => {
        v.corrects = 'legacy'
      },
      (v) => {
        v.author = 'operator-4'
      },
      (v) => {
        v.id = 'different-id'
      },
      (v) => {
        v.revision++
      },
      (v) => {
        v.revision++
        v.approval!.revision++
      },
      (v) => {
        v.approval = undefined
      },
      (v) => {
        v.approval!.contentKey += ' '
      },
      (v) => {
        v.approval!.reviewer = 'other-reviewer'
      },
      (v) => {
        v.reviewer = 'other-reviewer'
        v.approval!.reviewer = v.reviewer
      }
    ]
    const base = approved()
    for (const change of mutations) {
      const b = structuredClone(base)
      const [v] = rows(b)
      change(v)
      expect(validate(b, b.periods[0], v, 'zh-CN')).toBe('')
      expect(hasValidApproval(b, b.periods[0], v)).toBe(false)
      cannotPost(b)
    }
  })

  it('签署仅适用于同主体、同账簿、同期间的唯一凭证，序列化后仍可核对', () => {
    const book = approved(2)
    const [a, b] = rows(book)
    expect(a.approval!.contentKey).not.toBe(b.approval!.contentKey)
    b.approval = a.approval
    cannotPost(book)
    for (const field of ['entityId', 'id'] as const) {
      const other = approved()
      other[field] += '-copy'
      cannotPost(other)
    }
    expect(hasValidApproval(book, book.periods[1], a)).toBe(false)
    const reload: Book = JSON.parse(JSON.stringify(approved()))
    rows(reload)[0].entries = rows(reload)[0].entries.map(({ code, aux, flow, debit, credit, memo }) => ({
      memo,
      credit,
      debit,
      flow,
      aux,
      code
    }))
    expect(commit(reload, { type: 'post', ids: ids(reload) }, post).periods[0].vouchers[0].number).toBe('记-001')
  })

  it('整批校验先于正式编号，末行失败不写入、不占号，纯领域结果不更改原记录', () => {
    const b = approved(3)
    const broken = structuredClone(b)
    rows(broken)[2].entries[0].memo = '未经签署'
    cannotPost(broken)
    const before = structuredClone(b)
    const command = { type: 'post', ids: ids(b).reverse() } as const
    const result = journalBatch(b, periodId, command, post)
    if (!result.ok) throw Error(result.message)
    expect(result.rows.map((v) => v.postingSeq)).toEqual([1, 2, 3])
    expect(result.rows.map((v) => v.number)).toEqual(['记-001', '记-002', '记-003'])
    result.rows[0].entries[0].memo = '仅改返回值'
    expect(b).toEqual(before)
    const done = commit(b, command, post)
    expect(rows(done).map((v) => v.postingSeq)).toEqual([1, 2, 3])
    cannotPost(done)
  })

  it('跨月延续过账序号，期内正式号重排，新账独立起算', () => {
    const book = demoBook('zh-CN')
    const [oct, nov] = book.periods
    expect(oct.vouchers.map((v) => v.postingSeq)).toEqual([1, 2, 3, 4, 5, 6])
    expect(nov.vouchers.map((v) => v.postingSeq)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
    expect(nov.vouchers[0].number).toBe('记-001')
    const newBook = approved()
    const first = commit(newBook, { type: 'post', ids: ids(newBook) }, post)
    expect(rows(first)[0].postingSeq).toBe(1)
  })

  it('历史序号重复或正式号冲突时拒绝续编，先核查已有账簿', () => {
    const base = approved(3)
    const b = commit(base, { type: 'post', ids: ids(base).slice(0, 2) }, post)
    const [first, second, third] = rows(b)
    for (const conflict of [
      { postingSeq: first.postingSeq },
      { number: first.number },
      { postingSeq: 0 },
      { postingSeq: undefined }
    ]) {
      const copy = structuredClone(b)
      Object.assign(rows(copy)[1], conflict)
      expect(execute(copy, periodId, { type: 'post', ids: [third.id] }, 'zh-CN', post).ok).toBe(false)
    }
    expect(second.postingSeq).toBe(2)
    expect(rows(commit(b, { type: 'post', ids: [third.id] }, post))[2].postingSeq).toBe(3)
  })
})

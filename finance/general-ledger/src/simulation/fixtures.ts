import { establish } from '../domain/book.js'
import type { Account, Book, Entry, Flow, Source } from '../domain/types.js'
import { side } from '../domain/ledger.js'

export const chart: Account[] = [
  { code: '1001', name: '库存现金', category: 'asset', cash: true },
  { code: '1002', name: '银行存款', category: 'asset', cash: true },
  { code: '1122', name: '应收账款', category: 'asset', aux: 'customer' },
  { code: '1123', name: '预付账款', category: 'asset', aux: 'supplier' },
  { code: '1221', name: '其他应收款', category: 'asset' },
  { code: '1405', name: '库存商品', category: 'asset' },
  { code: '1601', name: '固定资产', category: 'asset' },
  { code: '1602', name: '累计折旧', category: 'asset' },
  { code: '2202', name: '应付账款', category: 'liability', aux: 'supplier' },
  { code: '2203', name: '预收账款', category: 'liability', aux: 'customer' },
  { code: '2211', name: '应付职工薪酬', category: 'liability' },
  { code: '2221', name: '应交税费', category: 'liability' },
  { code: '2241', name: '其他应付款', category: 'liability' },
  { code: '3001', name: '实收资本', category: 'equity' },
  { code: '3103', name: '本年利润', category: 'equity' },
  { code: '3104', name: '利润分配', category: 'equity' },
  { code: '5001', name: '主营业务收入', category: 'income' },
  { code: '5051', name: '其他业务收入', category: 'income' },
  { code: '5401', name: '主营业务成本', category: 'expense' },
  { code: '5601', name: '销售费用', category: 'expense' },
  { code: '5602', name: '管理费用', category: 'expense', aux: 'department' },
  { code: '5603', name: '财务费用', category: 'expense' }
]
export const extendedChart: Account[] = (
  [
    ...chart,
    { code: '1701', name: '无形资产', category: 'asset' },
    { code: '1702', name: '累计摊销', category: 'asset' },
    { code: '1121', name: '应收票据', category: 'asset' },
    { code: '5711', name: '营业外支出', category: 'expense' }
  ] satisfies Account[]
).sort((a, b) => a.code.localeCompare(b.code))
export function openingExample(): Entry[] {
  return [
    { code: '1002', ...side(5000000) },
    { code: '2202', aux: '苏盛外包', memo: 'P09', ...side(-200000) },
    { code: '3001', ...side(-4800000) }
  ]
}
export const months = ['2026-10', '2026-11']
export function sources(month: string): Source[] {
  const entry = (code: string, amount: number, aux?: string, flow?: Flow): Entry => ({
    code,
    ...side(amount * 100),
    aux,
    flow
  })
  const bank = (n: number, flow: Flow) => entry('1002', n, undefined, flow)
  const ar = (n: number, customer = '青禾文化') => entry('1122', n, customer)
  const ap = (n: number) => entry('2202', n, '苏盛外包')
  const admin = (n: number) => entry('5602', n, '管理部')
  const item = (
    day: string,
    id: string,
    summary: string,
    evidence: string,
    entries: Entry[],
    kind: Source['kind'] = 'regular',
    corrects?: string
  ): Source => ({ id, date: month + '-' + day, summary, evidence: id + ' · ' + evidence, entries, kind, corrects })
  return month === months[0]
    ? [
        item('08', 'R01', '青禾文化 · 项目 A 验收', '设计项目 A 验收单 · 赊销，尚未收款', [
          ar(7000),
          entry('5001', -7000)
        ]),
        item('15', 'R02', '青禾文化 · 项目 B 验收', '设计项目 B 验收单 · 赊销，尚未收款', [
          ar(5000),
          entry('5001', -5000)
        ]),
        item('19', 'P10', '苏盛外包 · 服务验收', '外包服务交付单 · 应付苏盛外包', [entry('5401', 3000), ap(-3000)]),
        item('22', 'B00', '支付苏盛外包服务费', '银行回单 · P09 结清 2,000 元，P10 支付 1,000 元', [
          ap(3000),
          bank(-3000, 'vendor')
        ]),
        item('31', 'W10', '计提十月管理人员工资', '工资计提表 · 管理部', [admin(4000), entry('2211', -4000)])
      ]
    : [
        item('08', 'W10-P', '发放十月工资', '银行付款回单 · 对应上月 W10', [entry('2211', 4000), bank(-4000, 'staff')]),
        item('12', 'P10-P', '结清外包款 P10', '苏盛外包付款回单 · P10 余款 2,000 元', [
          ap(2000),
          bank(-2000, 'vendor')
        ]),
        item(
          '17',
          'B01',
          '青禾文化 · 收上月项目款',
          '银行回单 · R01 7,000 元、R02 5,000 元。11 月 3、4 日补到两张销项票，仅作关联，未重复确认收入。',
          [bank(12000, 'sales'), ar(-12000)]
        ),
        item('18', 'R03', '领航信息 · 设计项目验收', '项目验收单 · 领航信息，合同金额 9,000 元', [
          ar(9000, '领航信息'),
          entry('5001', -9000)
        ]),
        item('20', 'R03-P', '领航信息 · 收部分项目款', '银行回单 · 核销 R03 3,500 元', [
          bank(3500, 'sales'),
          ar(-3500, '领航信息')
        ]),
        item(
          '21',
          'P11',
          '外包服务费 · 历史误分类',
          'P11 服务验收单 · 原凭证误列管理费用。与 C01 的两张更正凭证一起重演。',
          [admin(1800), ap(-1800)]
        ),
        item(
          '22',
          'C01-A',
          '冲回 P11 误列管理费用',
          'C01 更正单 · 冲回 P11 外包服务费错误分类',
          [ap(1800), admin(-1800)],
          'reversal',
          'P11'
        ),
        item(
          '22',
          'C01-B',
          '重制 P11 · 计入项目成本',
          'C01 更正单 · P11 外包服务费调整至主营业务成本',
          [entry('5401', 1800), ap(-1800)],
          'replacement',
          'P11'
        ),
        item('25', 'P11-P', '支付 P11 部分外包费', '银行付款回单 · 支付苏盛外包 600 元', [
          ap(600),
          bank(-600, 'vendor')
        ]),
        item('30', 'W11', '计提十一月管理人员工资', '工资计提表 · 管理部', [admin(4200), entry('2211', -4200)])
      ]
}
export function createBook(
  id: string,
  company: string,
  name: string,
  sample: boolean,
  entityId = 'entity-' + id
): Book {
  const book = establish(
    { entity: { id: entityId, name: company }, id, name, periods: months, chart },
    '财务主管 · 陈岚'
  )
  book.workflowMode = 'collaborative'
  book.sample = sample
  if (sample) for (const period of book.periods) period.sources = sources(period.id)
  return book
}

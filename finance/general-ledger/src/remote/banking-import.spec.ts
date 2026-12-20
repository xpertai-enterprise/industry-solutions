import { describe, it, expect } from 'vitest'
import type { BankProvider } from '../domain/banking-model.js'
import { defaultMapping, enteredAmount, exampleStatement, mappedRows, parseFile } from './banking-import.js'

function rows(input: string, provider: BankProvider = 'bank') {
  const file = parseFile(input)!
  return mappedRows(file, defaultMapping(file.header, provider), 'zh-CN', provider)
}
describe('statement source adapters', () => {
  it('maps different account perspectives, bank transaction numbers, timestamps and bilingual headers', () => {
    const csv = '记账日期,凭证号,银行流水号,借方发生额,贷方发生额\n20261101,记-001,TRA-1,50.01,'
    expect(rows(csv).rows[0]).toMatchObject({ transaction: 'TRA-1', amount: -5001, date: '2026-11-01' })
    expect(rows(csv, 'ledger').rows[0]).toMatchObject({ transaction: '记-001', amount: 5001 })
    const single = '日期,交易号,金额,借贷标志\n2026/11/1,001,30.01,贷'
    expect(rows(single, 'ledger').rows[0].amount).toBe(-3001)
    expect(rows(single).rows[0].amount).toBe(3001)
    for (const lang of ['zh-CN', 'en-US'] as const)
      expect(rows(exampleStatement('2026-11', lang)).rows.map((r) => r.amount)).toEqual([200000, 150000])
  })
  it('maps payment exports, source quotations, refunds, fees and reversals', () => {
    const file =
      '交易时间,商户单号,交易单号,金额(元),收/支,交易类型,备注\n2026-11-01 09:00:01,A,W-1,¥1.09,支出,手续费,"核对,手续费"'
    expect(rows(file, 'wechat').rows[0]).toMatchObject({
      kind: 'fee',
      transaction: 'W-1',
      summary: '核对,手续费',
      amount: -109
    })
    const alipay = '交易时间,支付宝交易号,收支金额,收支,交易分类\n2026-11-01 12:00,A,"1,234.01",收入,退款'
    expect(rows(alipay, 'alipay').rows[0]).toMatchObject({ kind: 'refund', amount: 123401 })
    const wecom =
      '日期\t企业支付订单号\t收入\t支出\t摘要\t类型\n2026.11.1\t001\t45\t\t"甲\n乙"\t冲正\n2026-11-02\t002\t\t50\t普通\t正常'
    expect(rows(wecom, 'wecom').rows).toMatchObject([
      { row: 2, summary: '甲\n乙', kind: 'reversal', amount: 4500 },
      { row: 4, amount: -5000 }
    ])
  })
  it('fails closed on ambiguous column mappings and malformed money', () => {
    expect(parseFile('交易号,交易号\n1,2')).toBeNull()
    expect(parseFile('交易号,摘要\n1,"bad')).toBeNull()
    expect(parseFile('a\n' + 'x\n'.repeat(501))).toBeNull()
    for (const line of [
      '2026-11-31,T1,200',
      '2026-11-01,,300',
      '2026-11-01,T1,-0.001',
      '2026-11-01,T1,0',
      '2026-11-01,T1,12,3'
    ]) {
      expect(rows('日期,交易号,金额\n' + line).error).not.toBe('')
    }
    expect(rows('日期,交易号,收入,支出\n2026-11-01,T1,10,10').rows).toEqual([])
    expect(enteredAmount('−12.34')).toBe(-1234)
    expect(enteredAmount('')).toBeNull()
  })
})
it('maps semicolon exports and preserves the bilingual exchange quote', () => {
  for (const header of ['日期;交易号;金额;币种;汇率;汇率来源', 'Date;Transaction;Amount;Currency;Rate;Rate source']) {
    expect(rows(header + '\n2026-11-01;FX;100.00;USD;7.25;demo').rows[0]).toMatchObject({
      amount: 10000,
      currency: 'USD',
      fx: { rate: '7.25', source: 'demo' }
    })
  }
})

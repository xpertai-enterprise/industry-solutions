import { MAX_LINE_FEN, totalsFit } from './amount.js'
import { side, validate, cashVouchers, value } from './ledger.js'
import type { Book, Draft, Entry, Flow, Locale, Period, Voucher } from './types.js'
import {
  activeRows,
  allocate,
  assetCard,
  billState,
  supplementalValue,
  invoiceEvidence,
  label,
  settlementLimit,
  settlementChoices,
  payrollBasis,
  recordStatus,
  refKey,
  related,
  stockBalance,
  subledgerSchema,
  voucherOf,
  type Group,
  type SubledgerCommand,
  type SubledgerEvent,
  type SubledgerRecord
} from './subledger-model.js'

export * from './subledger-model.js'
type Result = { ok: false; message: string } | { ok: true; detail: string }
type Preview = { ok: false; message: string } | { ok: true; row: SubledgerRecord }

const line = (code: string, amount: number, aux?: string, flow?: Flow): Entry => ({
  code,
  ...side(amount),
  ...(aux ? { aux } : {}),
  ...(flow ? { flow } : {})
})
const bank = (amount: number, flow: Flow) => line('1002', amount, undefined, flow)
const admin = (amount: number, department: string) => line('5602', amount, department)
const customer = (amount: number, party: string) => line('1122', amount, party)
const vendor = (amount: number, party: string) => line('2202', amount, party)
const gross = (v: Voucher) => v.entries.reduce((s, e) => s + e.debit, 0)
const accounted = (book: Book, r: SubledgerRecord) => ['posted', 'linked'].includes(recordStatus(book, r))

// Revisions share the same invoice number. A supplement may refer to its existing posting only.
function invoiceAssignedElsewhere(book: Book, business: string, voucherId?: string) {
  const key = refKey(business)
  const files = new Set(book.documents?.files.filter((f) => refKey(f.business) === key).map((f) => f.id))
  return book.documents?.allocations.some((a) => files.has(a.file) && !a.released && a.voucher !== voucherId)
}

// Only still-effective posted originals qualify. Never offer receipts, reversals or open corrections.
export function supplementChoices(book: Book, p: Period) {
  const rows = activeRows(book, p)
  const invoices = new Set(
    rows.filter((r) => r.event.kind === 'invoice' || r.event.kind === 'red').map((r) => r.voucherId)
  )
  return book.periods
    .filter((m) => m.id <= p.id)
    .flatMap((m) =>
      cashVouchers(m).flatMap((v) => {
        if (invoices.has(v.id) || m.vouchers.some((x) => x.corrects === v.id)) return []
        const bases = v.entries.filter((e) => (e.code === '1122' && e.debit > 0) || (e.code === '2202' && e.credit > 0))
        if (bases.length !== 1 || !bases[0].aux) return []
        const base = bases[0]
        if (
          base.code === '1122' &&
          !v.entries.some(
            (e) => e.credit > 0 && book.accounts.some((a) => a.code === e.code && a.category === 'income')
          )
        )
          return []
        const used = supplementalValue(rows, v.id)
        const origin = rows.find((r) => r.voucherId === v.id && r.stock)
        const returned = origin
          ? related(rows, origin.id)
              .filter((r) => r.event.kind === 'return')
              .reduce((s, r) => s + r.amount, 0)
          : 0
        const available = Math.abs(value(base)) - used - returned
        return available > 0
          ? [{ voucher: v, party: base.aux!, available, side: base.code === '1122' ? 'sale' : 'purchase' }]
          : []
      })
    )
}

export function previewSubledger(book: Book, p: Period, event: SubledgerEvent, locale: Locale, actor = ''): Preview {
  const t = label(locale)
  const fail = (zh: string, en: string): Preview => ({ ok: false, message: t(zh, en) })
  const rows = activeRows(book, p)
  if (event.date.slice(0, 7) !== p.id) return fail('登记日期须在本期内', 'Use a date in this period')
  const root = 'parent' in event ? rows.find((r) => r.id === event.parent) : undefined
  const descendants = root ? related(rows, root.id) : []
  if ('parent' in event && (!root || !accounted(book, root) || root.event.date > event.date))
    return fail('请先记账原业务，后续日期不得早于原单', 'Post the source first and check dates')
  if (root && descendants.some((r) => r.event.date > event.date || !accounted(book, r)))
    return fail('请先记账关联业务，并按日期顺序登记', 'Post related entries first. Use chronological dates.')
  const ref = event.kind === 'payroll' ? 'PAY-' + p.id : event.kind === 'pay' ? event.receipt : event.ref
  if (rows.some((r) => refKey(r.ref) === refKey(ref)))
    return fail('单据号已登记，请核对原单或关联记录', 'Document already registered. Review the original record.')
  if (
    book.periods.some(
      (m) =>
        m.id <= p.id &&
        (m.sources.some((s) => refKey(s.id) === refKey(ref)) ||
          m.cashRecords?.some((r) => r.document && refKey(r.document) === refKey(ref)))
    )
  )
    return fail(
      '该编号已用于业务来源或日记账，请核对原凭证',
      'Already used by a source or cashbook entry. Check the original voucher.'
    )
  const add = (
    group: Group,
    amount: number,
    summary: string,
    entries: Entry[],
    stock?: SubledgerRecord['stock'],
    linked?: Voucher
  ): Preview => {
    const row: SubledgerRecord = {
      id: 'SL-' + String((book.subledger?.rows.length ?? 0) + 1).padStart(5, '0'),
      period: p.id,
      actor,
      group,
      event,
      amount,
      ref
    }
    if (stock) row.stock = stock
    if (linked) row.voucherId = linked.id
    if (entries.length) {
      const missing = entries.find((e) => !book.accounts.some((a) => a.code === e.code))
      if (missing)
        return fail('请先在会计科目中增设 ' + missing.code, 'Add account ' + missing.code + ' in Accounts first')
      const incompatible = entries.find((e) => {
        const account = book.accounts.find((a) => a.code === e.code)!
        const category = e.code.startsWith('1')
          ? 'asset'
          : e.code.startsWith('2')
            ? 'liability'
            : e.code === '5001'
              ? 'income'
              : 'expense'
        return account.category !== category || !!account.cash !== (e.code === '1002')
      })
      if (incompatible)
        return fail(
          '请核对科目类别及资金属性 ' + incompatible.code,
          'Review account category and cash designation ' + incompatible.code
        )
      const draft: Draft = {
        date: event.date,
        summary: summary + ' · ' + ref,
        entries,
        evidence: [row.id, ref, root?.ref, 'party' in event ? event.party : undefined].filter(Boolean).join(' · ')
      }
      const error = validate(book, p, draft, locale)
      if (error) return { ok: false, message: error }
      if (
        !totalsFit([
          book.opening,
          ...book.periods.flatMap((m) => m.vouchers.map((v) => v.entries)),
          ...rows.flatMap((r) => (r.draft && !r.voucherId ? [r.draft.entries] : [])),
          entries
        ])
      )
        return fail('业务累计金额超出精确范围', 'Accumulated amounts exceed the exact range')
      row.draft = draft
    }
    return { ok: true, row }
  }
  const invalid = () => fail('原业务与当前操作不符或已办结', 'Invalid or completed source record')
  const e = event
  switch (e.kind) {
    case 'invoice':
    case 'supplement': {
      if (e.tax >= e.amount) return fail('税额须小于价税合计', 'Tax must be below the gross amount')
      if (e.kind === 'supplement') {
        const item = supplementChoices(book, p).find((x) => x.voucher.id === e.original)
        if (!item || item.party !== e.party || item.available < e.amount || item.voucher.date > e.date)
          return fail('请核对原凭证日期、往来单位与尚未补票金额', 'Check original date, party and remaining amount')
        const result = add('invoice', e.amount, '', [], undefined, item.voucher)
        if (result.ok) result.row.invoiceSide = item.side === 'sale' ? 'sale' : 'purchase'
        return result
      }
      if (e.route === 'expense') {
        if (!e.department) return fail('请填写费用承担部门', 'Enter an expense department')
        return add('invoice', e.amount, t('费用报销', 'Expense claim'), [
          admin(e.amount, e.department),
          line('2241', -e.amount)
        ])
      }
      return add('invoice', e.amount, t('开票确认收入', 'Invoiced sale'), [
        customer(e.amount, e.party),
        line('5001', e.tax - e.amount),
        ...(e.tax ? [line('2221', -e.tax)] : [])
      ])
    }
    case 'credit': {
      if (!root || root.event.kind !== 'supplement' || !root.voucherId) return invalid()
      const used = descendants.reduce((n, x) => n + x.amount, 0)
      const netTax = root.event.tax - descendants.reduce((n, x) => n + (x.event.kind === 'credit' ? x.event.tax : 0), 0)
      const balance = root.amount - used
      if (
        e.amount > balance ||
        e.tax >= e.amount ||
        e.tax > netTax ||
        (e.amount === balance ? netTax !== e.tax : balance - e.amount <= netTax - e.tax)
      )
        return fail(
          '红字价税、税额须与可冲余额相符，末次须结清尾差',
          'Credit exceeds remaining gross or tax. Clear both amounts on final credit.'
        )
      if (
        rows.some(
          (x) =>
            x.event.kind === 'return' &&
            x.event.date > e.date &&
            rows.find((parent) => x.event.kind === 'return' && parent.id === x.event.parent)?.voucherId ===
              root.voucherId
        )
      )
        return invalid()
      // Late invoices never booked revenue. Their credits only free the original invoice budget.
      return add('invoice', e.amount, '', [], undefined, voucherOf(book, root))
    }
    case 'red': {
      if (
        !root ||
        root.event.kind !== 'invoice' ||
        !root.draft ||
        descendants.length ||
        settlementLimit(book, p, rows, root) !== root.amount
      )
        return invalid()
      return add(
        'invoice',
        root.amount,
        t('红字发票冲回', 'Invoice credit'),
        root.draft.entries.map((x) => ({ ...x, debit: x.credit, credit: x.debit }))
      )
    }
    case 'settle': {
      if (!root || !['receipt', 'sale', 'invoice', 'asset'].includes(root.event.kind) || !('party' in root.event))
        return invalid()
      if (e.amount > settlementLimit(book, p, rows, root))
        return fail('收付金额超过未结金额', 'Settlement exceeds the outstanding amount')
      const candidates = settlementChoices(book, p, root, e.date)
      const other = e.also ?? []
      if (
        new Set(other.map((x) => x.parent)).size !== other.length ||
        other.some((x) => x.amount > (candidates.find((c) => c.id === x.parent)?.remaining ?? 0))
      )
        return fail(
          '合并单据重复、跨往来方或超出未结金额',
          'Check duplicate IDs, parties and open amounts of additional documents'
        )
      const total = other.reduce((s, x) => s + x.amount, e.amount)
      if (total > MAX_LINE_FEN) return fail('收付合计超出金额范围', 'Combined settlement exceeds the supported amount')
      const src = root.event
      const received = src.kind === 'sale' || (src.kind === 'invoice' && src.route === 'sale')
      const contra = src.kind === 'invoice' ? line('2241', total) : vendor(total, src.party)
      if (!received && src.kind !== 'invoice' && -available('2202', src.party) < total)
        return fail('该供应商应付余额不足，请核对既有付款', 'Check open payables and prior payments')
      if (received && available('1122', src.party) < total)
        return fail('该客户应收余额不足，请核对既有收款及票据', 'Check open receivables and bills for this customer')
      const result = add(
        root.group,
        total,
        received ? t('收回货款', 'Customer payment') : t('支付款项', 'Settlement'),
        received
          ? [bank(total, 'sales'), customer(-total, src.party)]
          : [contra, bank(-total, src.kind === 'asset' ? 'investOut' : src.kind === 'invoice' ? 'otherOut' : 'vendor')]
      )
      if (result.ok && result.row.draft && other.length)
        result.row.draft.evidence +=
          ' · ' + other.map((x) => candidates.find((c) => c.id === x.parent)!.ref).join(' / ')
      return result
    }
    case 'payroll': {
      if (rows.some((r) => r.event.kind === 'payroll' && r.period === p.id))
        return fail('本期已有工资汇总', 'This period already has a payroll run')
      const { gross: total, net } = payrollBasis(e)
      if (total <= 0 || total > MAX_LINE_FEN || net <= 0)
        return fail('应发与实发须为正，请核对各项扣款', 'Gross and net pay must be positive. Check deductions.')
      const previous = p.vouchers.filter(
        (v) => v.kind !== 'reversal' && v.entries.some((x) => x.code === '2211' && x.credit > 0)
      )
      if (previous.length) {
        const v = previous[0]
        if (
          previous.length !== 1 ||
          v.status !== 'posted' ||
          v.entries.length !== 2 ||
          gross(v) !== total ||
          v.date !== e.date ||
          !v.entries.some((x) => x.code === '5602' && x.debit === total) ||
          p.vouchers.some((x) => x.corrects === v.id)
        )
          return fail(
            '本月已有薪酬计提，请按同日、同金额的已记账管理费用工资凭证核对',
            'Payroll exists. Match the posted administration accrual by date and amount.'
          )
        return add('payroll', total, '', [], undefined, v)
      }
      if (p.sources.some((s) => s.entries.some((x) => x.code === '2211' && x.credit > 0)))
        return fail('请先处理已有工资来源单据', 'Post the existing payroll source first')
      return add('payroll', total, t('计提工资', 'Payroll accrual'), [admin(total, '管理部'), line('2211', -total)])
    }
    case 'pay': {
      if (!root || root.event.kind !== 'payroll' || descendants.length) return invalid()
      const { gross: total, net } = payrollBasis(root.event)
      if (net !== e.amount) return fail('银行支出须与实发合计一致', 'Bank payment must equal net pay')
      if (-available('2211') < total)
        return fail('应付职工薪酬余额不足，请核对是否已发放', 'Insufficient payroll balance. Check prior payments.')
      const deductions = root.event.insurance + root.event.housing
      return add('payroll', net, t('工资发放核销', 'Payroll settlement'), [
        line('2211', total),
        bank(-net, 'staff'),
        ...(deductions ? [line('2241', -deductions)] : []),
        ...(root.event.withheld ? [line('2221', -root.event.withheld)] : [])
      ])
    }
    case 'asset':
      if (e.residual >= e.amount || e.amount - e.residual < e.months)
        return fail(
          '请核对原值、残值和使用月数，每月折旧至少一分',
          'Check residual value and useful life. Each month must allocate at least one cent.'
        )
      return add(
        'asset',
        e.amount,
        (e.category === 'intangible' ? t('购入无形资产', 'Intangible purchase') : t('固定资产购置', 'Asset purchase')) +
          ' · ' +
          e.name,
        [line(e.category === 'intangible' ? '1701' : '1601', e.amount), vendor(-e.amount, e.party)]
      )
    case 'depreciate':
    case 'retire':
    case 'change':
    case 'transfer': {
      if (!root || root.event.kind !== 'asset') return invalid()
      const card = assetCard(rows, root)
      const accumulated = card.intangible ? '1702' : '1602'
      if (card.retired) return invalid()
      if (e.kind === 'transfer') {
        if (e.department === card.department) return fail('请选择不同的使用部门', 'Choose a different department')
        return add('asset', 0, '', [])
      }
      const due = card.charge(p.id)
      if (e.kind === 'change') {
        if (due > 0 || card.change?.period === p.id)
          return fail('先计提到本期，每期仅变更一次', 'Accrue through this period before changing the plan once.')
        if (card.net - e.residual < e.months)
          return fail('变更后每月可分摊金额须至少一分', 'Revised monthly amount must be at least one cent')
        return add('asset', card.net, '', [])
      }
      if (e.kind === 'retire') {
        if (due > 0) return fail('请先完成本期折旧或摊销', 'Accrue depreciation or amortization first')
        return add('asset', card.net, t('资产报废', 'Asset retirement'), [
          ...(card.charged ? [line(accumulated, card.charged)] : []),
          ...(card.net ? [line('5711', card.net)] : []),
          line(card.intangible ? '1701' : '1601', -root.amount)
        ])
      }
      if (due <= 0 || card.charges.some((x) => x.period === p.id))
        return fail('本期无应计金额或已计提', 'No charge due or already charged this period')
      return add('asset', due, card.intangible ? t('计提摊销', 'Amortization') : t('计提折旧', 'Depreciation'), [
        admin(due, card.department),
        line(accumulated, -due)
      ])
    }
    case 'count': {
      const state = stockBalance(rows, e.sku, e.warehouse)
      if (state.quantity < 1 || state.movements.some((x) => x.event.date > e.date || !accounted(book, x)))
        return fail(
          '请先记账该商品的出入库，并确认有结存成本',
          'Post prior movements for this SKU and verify its positive stock.'
        )
      const delta = e.counted - state.quantity
      const amount = allocate(state.value, Math.abs(delta), state.quantity)
      if (amount > MAX_LINE_FEN || (delta < 0 && state.value - amount < e.counted))
        return fail('盘点差异金额超出范围', 'Check stock count variance')
      const signed = delta > 0 ? amount : -amount
      return add(
        'stock',
        amount,
        delta > 0 ? t('盘盈', 'Count surplus') : t('盘亏', 'Count shortage'),
        delta ? [line('1405', signed), admin(-signed, e.department)] : [],
        { sku: e.sku, warehouse: e.warehouse, quantity: delta, value: signed }
      )
    }
    case 'receipt':
    case 'sale':
    case 'return': {
      const original = root?.event
      const item =
        e.kind === 'return' ? (original?.kind === 'receipt' || original?.kind === 'sale' ? original : undefined) : e
      if (!item) return invalid()
      const { sku, warehouse, party } = item
      const state = stockBalance(rows, sku, warehouse)
      if (state.movements.some((x) => x.event.date > e.date || !accounted(book, x)))
        return fail(
          '请按日期顺序登记，先记账同一仓库商品的在途出入库',
          'Use chronological order and post earlier movements for this item and warehouse'
        )
      const movement = (quantity: number, value: number) => ({ sku, warehouse, quantity, value })
      if (e.kind === 'receipt') {
        const batch = rows.flatMap((r) =>
          r.event.kind === 'receipt' &&
          refKey(r.event.order) === refKey(e.order) &&
          refKey(r.event.sku) === refKey(e.sku)
            ? [r.event]
            : []
        )
        if (
          batch.some((b) => b.party !== e.party || b.ordered !== e.ordered) ||
          batch.reduce((s, b) => s + b.qty, 0) + e.qty > e.ordered
        )
          return fail(
            '同采购单商品须保持供应商和订购数一致，累计收货不能超订',
            'Match vendor and ordered quantity. Receipts cannot exceed the purchase order.'
          )
        if (e.amount < e.qty) return fail('单件成本须至少一分', 'Unit cost must be at least one cent')
        return add(
          'stock',
          e.amount,
          t('采购入库', 'Goods received') + ' · ' + sku,
          [line('1405', e.amount), vendor(-e.amount, party)],
          movement(e.qty, e.amount)
        )
      }
      if (e.kind === 'sale') {
        if (state.quantity < e.qty) return fail('该仓可用库存不足', 'Insufficient quantity in this warehouse')
        const cost = allocate(state.value, e.qty, state.quantity)
        if (cost <= 0 || cost > MAX_LINE_FEN || e.amount < e.qty)
          return fail('请核对销售数量、金额与结转成本', 'Check quantity, sales amount and cost')
        return add(
          'stock',
          e.amount,
          t('销售出库', 'Goods sold') + ' · ' + sku,
          [customer(e.amount, party), line('5001', -e.amount), line('5401', cost), line('1405', -cost)],
          movement(-e.qty, -cost)
        )
      }
      if (!root?.stock) return invalid()
      const returned = descendants.reduce((s, r) => s + (r.event.kind === 'return' ? r.event.qty : 0), 0)
      if (e.qty + returned > item.qty) return fail('退货数量超过原单可退数量', 'Return exceeds original quantity')
      const part = (n: number) => allocate(n, e.qty + returned, item.qty) - allocate(n, returned, item.qty)
      const amount = part(root.amount)
      if (amount > settlementLimit(book, p, rows, root))
        return fail(
          '退货超过原单未结金额，请先核对收付款',
          'Return exceeds outstanding balance. Review settlements first.'
        )
      if (supplementalValue(rows, root.voucherId!) > root.amount - allocate(root.amount, e.qty + returned, item.qty))
        return fail(
          '退货后已关联发票超出原单净额，请先核对发票',
          'Invoiced amount would exceed the remaining order value'
        )
      if (item.kind === 'receipt') {
        if (
          state.quantity < e.qty ||
          state.value < amount ||
          (state.quantity === e.qty && state.value !== amount) ||
          state.value - amount < state.quantity - e.qty
        )
          return fail(
            '采购退货会导致库存数量与金额不符，请核对剩余成本',
            'Return would leave inconsistent stock or cost'
          )
        return add(
          'stock',
          amount,
          t('采购退货', 'Purchase return') + ' · ' + sku,
          [vendor(amount, party), line('1405', -amount)],
          movement(-e.qty, -amount)
        )
      }
      const cost = part(-root.stock.value)
      return add(
        'stock',
        amount,
        t('销售退货', 'Sales return') + ' · ' + sku,
        [line('5001', amount), customer(-amount, party), line('1405', cost), line('5401', -cost)],
        movement(e.qty, cost)
      )
    }
    case 'bill': {
      if (e.due < e.date) return fail('到期日不得早于收票日', 'Maturity must not precede receipt')
      if (available('1122', e.party) < e.amount)
        return fail('票面金额超过该客户可转应收账款', 'Face value exceeds available customer receivables')
      return add('bill', e.amount, t('收到应收票据', 'Bill received'), [
        line('1121', e.amount),
        customer(-e.amount, e.party)
      ])
    }
    case 'discount':
    case 'endorse':
    case 'redeem':
    case 'recover':
    case 'recourse': {
      if (!root || root.event.kind !== 'bill') return invalid()
      const ledger = billState(rows, root)
      if (e.kind === 'recover') {
        const claim = descendants.find((x) => x.event.kind === 'recourse')
        if (
          !claim ||
          e.amount > ledger.claim ||
          e.amount > settlementLimit(book, p, rows, claim) ||
          available('1122', root.event.party) < e.amount
        )
          return fail(
            '追索回款超过未收金额或客户应收余额',
            'Recovery exceeds the outstanding claim or customer balance'
          )
        return add('bill', e.amount, t('追索回款', 'Claim recovery'), [
          bank(e.amount, 'sales'),
          customer(-e.amount, root.event.party)
        ])
      }
      if (!ledger.held || (descendants.length && (e.kind === 'discount' || e.kind === 'endorse'))) return invalid()
      const face = e.kind === 'redeem' ? e.amount : ledger.held
      if (face > ledger.held || available('1121') < face)
        return fail('兑付金额超过票据剩余面额或科目余额', 'Amount exceeds the remaining face value or notes balance')
      if ((e.kind === 'discount' || e.kind === 'endorse') && e.date >= root.event.due)
        return fail('到期后不可贴现或背书', 'Discounts and endorsements must precede maturity')
      if ((e.kind === 'redeem' || e.kind === 'recourse') && e.date < root.event.due)
        return fail('到期后才可登记兑付或拒付追索', 'Settlement and dishonor start at maturity')
      const credit = line('1121', -face)
      if (e.kind === 'discount') {
        if (e.amount + e.fee !== root.amount)
          return fail('净到账与贴现息之和须等于票面金额', 'Net proceeds plus fees must equal face value')
        return add('bill', e.amount, t('无追索权贴现', 'Non-recourse discount'), [
          bank(e.amount, 'sales'),
          line('5603', e.fee),
          credit
        ])
      }
      if (e.kind === 'endorse') {
        if (-available('2202', e.supplier) < root.amount)
          return fail('该供应商应付余额不足', 'Insufficient payable to this supplier')
        return add('bill', root.amount, t('背书支付', 'Endorsed payment'), [vendor(root.amount, e.supplier), credit])
      }
      if (e.kind === 'recourse')
        return add('bill', face, t('拒付转回客户应收', 'Dishonored bill'), [customer(face, root.event.party), credit])
      return add('bill', face, t('到期兑付', 'Bill collected'), [bank(face, 'sales'), credit])
    }
  }
  // Pending increases are not available. Pending reductions reserve the corresponding balance.
  function available(code: string, party?: string) {
    const liability = code === '2211' || code === '2202'
    const matches = (e: Entry) => e.code === code && (!party || e.aux === party)
    const closing = book.opening.filter(matches).reduce((s, e) => s + value(e), 0)
    const posted = book.periods
      .filter((m) => m.id <= p.id)
      .flatMap((m) => m.vouchers)
      .filter((v) => v.status === 'posted')
    const balance = posted.reduce((s, v) => s + v.entries.filter(matches).reduce((a, b) => a + value(b), 0), closing)
    const asOf = posted
      .filter((v) => v.date <= event.date)
      .reduce((s, v) => s + v.entries.filter(matches).reduce((a, b) => a + value(b), 0), closing)
    const availableBeforeReservations = liability ? Math.max(asOf, balance) : Math.min(asOf, balance)
    return rows
      .filter((r) => !accounted(book, r))
      .reduce(
        (s, r) =>
          s + (r.draft?.entries.filter(matches).reduce((a, b) => a + (liability ? b.debit : -b.credit), 0) ?? 0),
        availableBeforeReservations
      )
  }
}

export function applySubledger(
  book: Book,
  period: Period,
  command: SubledgerCommand,
  locale: Locale,
  actor: string,
  attach: (draft: Draft) => Voucher
): Result {
  const t = label(locale)
  const fail = (zh: string, en: string): Result => ({ ok: false, message: t(zh, en) })
  const checked = subledgerSchema.safeParse(command)
  if (!checked.success) return fail('请核对业务资料格式与金额', 'Check business fields and amounts')
  if (!actor.trim() || !book.active || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing'))
    return fail('请在已启用、结转前的开放期内办理', 'Use an active period before closing')
  const op = checked.data.op
  if (op.kind === 'record') {
    const result = previewSubledger(book, period, op.event, locale, actor)
    if (!result.ok) return result
    const original = invoiceEvidence(book, result.row)
    if (
      result.row.group === 'invoice' &&
      ['supplement', 'invoice', 'credit', 'red'].includes(op.event.kind) &&
      original.current
    ) {
      if (original.status === 'amount' || original.status === 'rejected')
        return fail(
          '同票号原件金额不符或已退回，请先核对原件',
          'Invoice original has a different total or was rejected'
        )
      if (!result.row.draft && original.status !== 'approved')
        return fail('请先在原件页完成该补票或红字票核验', 'Review the supporting original before linking')
      if (!result.row.draft && invoiceAssignedElsewhere(book, original.current.business, result.row.voucherId))
        return fail('同票原件已分配至其他凭证，请先核对原件', 'This invoice is allocated to another voucher')
      result.row.originalId = original.current.id
    }
    const state = (book.subledger ??= { rows: [] })
    state.rows.push(result.row)
    return { ok: true, detail: [result.row.id, result.row.group, t('登记', 'Registered'), result.row.ref].join(' · ') }
  }
  const row = activeRows(book, period).find((r) => r.period === period.id && r.id === op.id)
  if (!row) return fail('业务记录已变化，请刷新', 'Refresh the source record')
  if (op.kind === 'draft') {
    if (!row.draft || row.voucherId) return fail('已关联凭证或无需制证', 'Voucher already linked or unnecessary')
    if (row.event.kind === 'invoice' || row.event.kind === 'red') {
      const evidence = invoiceEvidence(book, row)
      if (evidence.status !== 'missing' && evidence.status !== 'approved')
        return fail('同号原件尚未核验通过，请先在原件页处理', 'Review the matching original in Documents first')
      if (evidence.current) {
        const file = evidence.current
        if (invoiceAssignedElsewhere(book, file.business))
          return fail('同票原件已分配，不能重复制证', 'This invoice is already allocated to a voucher')
        row.originalId = file.id
      }
    }
    const error = validate(book, period, row.draft, locale)
    if (error) return { ok: false, message: error }
    row.voucherId = attach(row.draft).id
    return { ok: true, detail: row.id + ' · ' + t('生成凭证草稿', 'Draft created') + ' · ' + row.ref }
  }
  if (['change', 'transfer'].includes(row.event.kind) && 'parent' in row.event) {
    const updates = related(activeRows(book, period), row.event.parent)
    if (updates.at(-1)?.id !== row.id)
      return fail('后续业务已引用该版本，不能撤销', 'A subsequent event uses this revision')
  }
  if (row.event.kind === 'credit') {
    const original = activeRows(book, period).find(
      (r) => r.id === row.voucherId || (r.stock && r.voucherId === row.voucherId)
    )
    const active = activeRows(book, period)
    const revised = active.filter((x) => x.id !== row.id)
    const base = original
      ? original.amount -
        related(active, original.id)
          .filter((x) => x.event.kind === 'return')
          .reduce((s, x) => s + x.amount, 0)
      : undefined
    const v = voucherOf(book, row)
    const limit = base ?? v?.entries.find((x) => (x.code === '1122' && x.debit) || (x.code === '2202' && x.credit))
    if (
      !limit ||
      supplementalValue(revised, row.voucherId!) > (typeof limit === 'number' ? limit : Math.abs(value(limit)))
    )
      return fail('额度已用于后续补票或退货，不能撤销', 'Later credits or returns have consumed this allocation')
  }
  const v = voucherOf(book, row)
  if (
    related(activeRows(book, period), row.id).length ||
    (row.voucherId && row.draft && (!v || !['draft', 'returned'].includes(v.status)))
  )
    return fail('关联业务已生效或凭证已送审，不能撤销', 'Related records exist or the voucher was submitted')
  if (v && row.draft) {
    if (book.documents?.allocations.some((a) => a.voucher === v.id && !a.released))
      return fail('请先解除原件分配', 'Unlink supporting documents first')
    if (period.cashRecords?.some((r) => r.voucherId === v.id))
      return fail('请先解除日记账关联', 'Unlink the cashbook entry first')
    period.vouchers = period.vouchers.filter((x) => x.id !== v.id)
  }
  row.voidedBy = actor
  return { ok: true, detail: row.id + ' · ' + t('撤销登记', 'Voided') + ' · ' + row.ref }
}

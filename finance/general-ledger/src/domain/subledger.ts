import { MAX_LINE_FEN, totalsFit } from './amount.js'
import { side, validate, cashVouchers, value } from './ledger.js'
import type { Book, Draft, Entry, Flow, Locale, Period, Voucher } from './types.js'
import {
  activeRows,
  allocate,
  assetCard,
  label,
  settlementLimit,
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
        const used = rows
          .filter((r) => r.event.kind === 'supplement' && r.voucherId === v.id)
          .reduce((s, r) => s + r.amount, 0)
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
        return add('invoice', e.amount, '', [], undefined, item.voucher)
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
      const src = root.event
      const received = src.kind === 'sale' || (src.kind === 'invoice' && src.route === 'sale')
      const contra = src.kind === 'invoice' ? line('2241', e.amount) : vendor(e.amount, src.party)
      if (!received && src.kind !== 'invoice' && -available('2202', src.party) < e.amount)
        return fail('该供应商应付余额不足，请核对既有付款', 'Check open payables and prior payments')
      if (received && available('1122', src.party) < e.amount)
        return fail('该客户应收余额不足，请核对既有收款及票据', 'Check open receivables and bills for this customer')
      return add(
        root.group,
        e.amount,
        received ? t('收回货款', 'Customer payment') : t('支付款项', 'Settlement'),
        received
          ? [bank(e.amount, 'sales'), customer(-e.amount, src.party)]
          : [
              contra,
              bank(-e.amount, src.kind === 'asset' ? 'investOut' : src.kind === 'invoice' ? 'otherOut' : 'vendor')
            ]
      )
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
      return add('asset', e.amount, t('固定资产购置', 'Asset purchase') + ' · ' + e.name, [
        line('1601', e.amount),
        vendor(-e.amount, e.party)
      ])
    case 'depreciate':
    case 'retire':
    case 'transfer': {
      if (!root || root.event.kind !== 'asset') return invalid()
      const card = assetCard(rows, root)
      if (card.retired) return invalid()
      if (e.kind === 'transfer') {
        if (e.department === card.department) return fail('请选择不同的使用部门', 'Choose a different department')
        return add('asset', 0, '', [])
      }
      const months = (v: string) => Number(v.slice(0, 4)) * 12 + Number(v.slice(5, 7))
      const elapsed = months(p.id) - months(root.period)
      const count = card.months
      if (e.kind === 'retire') {
        if (count < Math.min(elapsed, root.event.months))
          return fail('请先计提本月折旧', 'Record depreciation through this period first')
        return add('asset', card.net, t('资产报废', 'Asset retirement'), [
          ...(card.charged ? [line('1602', card.charged)] : []),
          ...(card.net ? [line('5711', card.net)] : []),
          line('1601', -root.amount)
        ])
      }
      if (elapsed < 1 || count >= root.event.months || card.charges.some((x) => x.period === p.id))
        return fail(
          '购入次月起计提，每月一次，到期停止',
          'Start in the next month. Only one charge per month within useful life.'
        )
      // Show missed months as a cumulative adjustment. No prior ledger is rewritten.
      const charge =
        allocate(root.amount - root.event.residual, Math.min(root.event.months, elapsed), root.event.months) -
        card.charged
      return add(
        'asset',
        charge,
        elapsed > count + 1 ? t('补计累计折旧', 'Depreciation catch-up') : t('计提折旧', 'Depreciation'),
        [admin(charge, card.department), line('1602', -charge)]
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
      const invoices = rows.filter((r) => r.event.kind === 'supplement' && r.voucherId === root.voucherId)
      if (invoices.reduce((s, r) => s + r.amount, 0) > root.amount - allocate(root.amount, e.qty + returned, item.qty))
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
    case 'recourse': {
      if (!root || root.event.kind !== 'bill' || descendants.length) return invalid()
      if (available('1121') < root.amount)
        return fail('票据科目余额不足，请核对台账', 'Check the notes receivable balance')
      if ((e.kind === 'discount' || e.kind === 'endorse') && e.date >= root.event.due)
        return fail('到期后不可贴现或背书', 'Discounts and endorsements must precede maturity')
      if ((e.kind === 'redeem' || e.kind === 'recourse') && e.date < root.event.due)
        return fail('到期后才可登记兑付或拒付追索', 'Settlement and dishonor start at maturity')
      const credit = line('1121', -root.amount)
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
        return add('bill', root.amount, t('拒付转回客户应收', 'Dishonored bill'), [
          customer(root.amount, root.event.party),
          credit
        ])
      if (e.amount !== root.amount) return fail('兑付回款须与票面金额一致', 'Receipt must equal face value')
      return add('bill', root.amount, t('到期兑付', 'Bill collected'), [bank(root.amount, 'sales'), credit])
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
    const state = (book.subledger ??= { rows: [] })
    state.rows.push(result.row)
    return { ok: true, detail: [result.row.id, result.row.group, t('登记', 'Registered'), result.row.ref].join(' · ') }
  }
  const row = activeRows(book, period).find((r) => r.period === period.id && r.id === op.id)
  if (!row) return fail('业务记录已变化，请刷新', 'Refresh the source record')
  if (op.kind === 'draft') {
    if (!row.draft || row.voucherId) return fail('已关联凭证或无需制证', 'Voucher already linked or unnecessary')
    const error = validate(book, period, row.draft, locale)
    if (error) return { ok: false, message: error }
    row.voucherId = attach(row.draft).id
    return { ok: true, detail: row.id + ' · ' + t('生成凭证草稿', 'Draft created') + ' · ' + row.ref }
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

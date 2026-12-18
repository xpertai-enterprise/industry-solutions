import { findOriginalQuote, findPreviewQuote, locatePreviewQuote, originalPreviewKind } from './original-evidence'

describe('original document evidence matching', () => {
  it('finds across layout whitespace and full-width characters, preserving original offsets', () => {
    const content = '产品\n额 定 功 率：１５０ kW\n防护等级 IP67'
    const [match] = findOriginalQuote(content, '额定功率:150kW')
    expect(content.slice(match.start, match.end)).toBe('额 定 功 率：１５０ kW')
  })
  it('never substitutes mismatched engineering numbers, units or punctuation', () => {
    expect(findOriginalQuote('功率 15 kW；电压 800 V', '功率 150 kW')).toEqual([])
    expect(findOriginalQuote('功率 150 W', '功率 150 kW')).toEqual([])
    expect(findOriginalQuote('IP54', 'IP67')).toEqual([])
  })
  it('keeps persisted evidence validation strict when a quote contains table delimiters', () => {
    expect(findOriginalQuote('汽车电动机IP67', '| 汽车电动机 | IP67 |')).toEqual([])
  })
  it.each(['', ' |'])('locates an OCR table clause with optional closing delimiter %j', (closing) => {
    const clause = '备注1、汽车驱动电机资料、试验报告，2份/台套 电子版1份/台套，'
    const content = `前文\n${clause}\n后文`
    const quote = `| 备注 | 1、汽车驱动电机资料、试验报告，2份/台套 电子版1份/台套，${closing}`
    const matches = findPreviewQuote(content, quote)
    expect(matches).toHaveLength(1)
    expect(content.slice(matches[0].start, matches[0].end)).toBe(clause)
  })
  it('retains every table cell, repeated occurrence and original UTF-16 offset', () => {
    const clause = '汽车电动机\n额 定 功 率：１５０ kW'
    const content = `😀 ${clause}；${clause}`
    const matches = findPreviewQuote(content, '| 汽车电动机 | 额定功率:150kW |')
    expect(matches).toHaveLength(2)
    expect(matches.map(match => content.slice(match.start, match.end))).toEqual([clause, clause])
    expect(findPreviewQuote('额定功率:150kW', '| 汽车电动机 | 额定功率:150kW |')).toEqual([])
  })
  it('prefers literal evidence when the original itself contains Markdown', () => {
    const quote = '| 汽车电动机 | IP67 |'
    const content = `汽车电动机IP67\n${quote}`
    const matches = findPreviewQuote(content, quote)
    expect(matches).toHaveLength(1)
    expect(content.slice(matches[0].start, matches[0].end)).toBe(quote)
  })
  it('preserves escaped literal pipes inside table cells', () => {
    const quote = '| 汽车电动机标识 | A\\|B |'
    expect(findPreviewQuote('汽车电动机标识A|B', quote)).toHaveLength(1)
    expect(findPreviewQuote('汽车电动机标识AB', quote)).toEqual([])
  })
  it('locates a merged table cell repeated across OCR columns without repeating the highlight', () => {
    const clause = '第五条：汽车驱动电机包装采用木箱，按约定技术规定执行。'
    const quote = `| ${Array(22).fill(clause).join(' | ')} |`
    const content = `前文${clause}后文`
    const matches = findPreviewQuote(content, quote)
    expect(matches).toHaveLength(1)
    expect(content.slice(matches[0].start, matches[0].end)).toBe(clause)
    expect(findOriginalQuote(content, quote)).toEqual([])
  })
  it('recognizes an unfinished final copy only after identical complete merged cells', () => {
    const clause = '第二条：汽车驱动电机质保期限为18个月，按合同约定执行。'
    expect(findPreviewQuote(clause, `| ${clause} | ${clause} | ${clause.slice(0, 14)}`)).toHaveLength(1)
    expect(findPreviewQuote(clause, `| ${clause} | ${clause} | 第三条：新增要求`)).toEqual([])
    expect(findPreviewQuote(clause, `| ${clause} | ${clause} | ${clause.slice(0, 14)} |`)).toEqual([])
  })
  it('never discards distinct merged-cell values or changes their order', () => {
    const first = '汽车驱动电机质保18个月'
    const second = '汽车驱动电机质保24个月'
    expect(findPreviewQuote(first, `| ${first} | ${second} |`)).toEqual([])
    expect(findPreviewQuote(second + first, `| ${first} | ${second} |`)).toEqual([])
  })
  it('distinguishes a complete merged-cell match from a partial OCR location', () => {
    const clause = '第七条：汽车驱动电机验收方法及异议期限，收到货后十天内提出异议。'
    const different = clause.replace('收到货', '收货到')
    expect(locatePreviewQuote(clause, `| ${clause} | ${clause} |`).complete).toBe(true)
    const result = locatePreviewQuote(clause, `| ${different} | ${different} |`)
    expect(result.complete).toBe(false)
    expect(result.matches.map(match => clause.slice(match.start, match.end))).toEqual(['汽车驱动电机验收方法及异议期限'])
  })
  it('highlights only unchanged context when an OCR value differs', () => {
    const context = '汽车驱动电机请按维护手册要求进行安装维护'
    const content = `${context}；质保期限为18个月。`
    const quote = `${context}；质保期限为24个月。`
    const result = locatePreviewQuote(content, quote)
    expect(result.complete).toBe(false)
    expect(result.matches.map(match => content.slice(match.start, match.end))).toEqual([context])
    expect(findPreviewQuote(content, quote)).toEqual([])
  })
  it('does not use ambiguous context or short values as a partial location', () => {
    const context = '汽车驱动电机请按维护手册要求进行安装维护'
    expect(locatePreviewQuote(`${context}；${context}`, `${context}；质保期限24个月`).matches).toEqual([])
    expect(locatePreviewQuote('电压800V；IP67', '电压800V；IP54').matches).toEqual([])
  })
  it('deduplicates partial ranges so DOM highlighting never surrounds the same text twice', () => {
    const context = '汽车驱动电机请按维护手册要求进行安装维护'
    const result = locatePreviewQuote(context, `${context}；${context}；质保期限24个月`)
    expect(result.complete).toBe(false)
    expect(result.matches).toEqual([{ start: 0, end: context.length }])
  })
  it.each([
    ['汽车电动机AB', '汽车电动机 A | B'],
    ['汽车电动机A', '| 汽车电动机A |'],
    ['汽车电动机AB', '| 汽车电动机 | `A|B` |'],
    ['汽车电动机150kW', '| 汽车电动机 | 15kW |'],
    ['汽车电动机150W', '| 汽车电动机 | 150kW |'],
    ['汽车电动机AB', '| 汽车电动机 | A/B |'],
    ['汽车电动机IP54', '| 汽车电动机 | IP67 |']
  ])('does not treat content differences as table formatting: %s / %s', (content, quote) => {
    expect(findPreviewQuote(content, quote)).toEqual([])
  })
  it('returns repeated matches instead of pretending the first occurrence is unique', () => {
    expect(findOriginalQuote('第1行 IP67\n第2行 IP67', 'IP67')).toHaveLength(2)
    expect(findOriginalQuote('正文', '   ')).toEqual([])
  })
  it('retains UTF-16 offsets and handles compatibility ligatures', () => {
    const text = '😀 Aﬃnity'
    const [match] = findOriginalQuote(text, 'Affinity')
    expect(text.slice(match.start, match.end)).toBe('Aﬃnity')
  })
  it.each([['document.PDF', '', 'pdf'], ['notice.docx', '', 'docx'], ['order.xlsx', '', 'sheet'], ['order.csv', '', 'sheet'], ['source.jpg', 'image/jpeg', 'image'], ['source.txt', '', 'text'], ['source.html', 'text/html', 'unsupported'], ['old.doc', '', 'unsupported']])('uses the original format for %s', (name, mime, kind) => {
    expect(originalPreviewKind(name, mime)).toBe(kind)
  })
})

import { canonicalInvestigationQuote } from './evidence-quote'

it.each([
  ['Automotive motor\\n6 leads', 'Automotive motor\n6 leads'],
  ['Automotive motor\n6 leads', 'Automotive motor\\n6 leads'],
  ['Automotive motor\r\n6 leads', 'Automotive motor\n6 leads'],
  ['Automotive motor\\r\\n6 leads', 'Automotive motor\n6 leads'],
  ['Automotive motor\\n6 leads\n380 V', 'Automotive motor\n6 leads\\n380 V']
])('restores only newline encodings to the exact source substring: %j', (original, submitted) => {
  expect(canonicalInvestigationQuote(`Heading | ${original} | end`, submitted)).toBe(original)
})

it('keeps exact quotes unchanged, including when another equivalent encoding exists', () => {
  const quote = 'Automotive motor\n6 leads'
  expect(canonicalInvestigationQuote(`${quote}; Automotive motor\\n6 leads`, quote)).toBe(quote)
})

it.each([
  'Automotive motor\n3 leads', 'Automotive motor \n6 leads',
  'Automotive motor\n6 leads.', 'automotive motor\n6 leads',
  'Automotive motor 6 leads', 'Automotive motor\t6 leads',
  'Automotive motor\n...6 leads', ''
])('does not repair altered content, spaces, punctuation or invented quotes: %j', quote => {
  expect(canonicalInvestigationQuote('Automotive motor\\n6 leads', quote)).toBeUndefined()
})

it('rejects ambiguous encoded matches and does not recursively unescape backslashes', () => {
  expect(canonicalInvestigationQuote('Automotive motor\\n6 leads; Automotive motor\r\n6 leads', 'Automotive motor\n6 leads')).toBeUndefined()
  expect(canonicalInvestigationQuote('Automotive motor\\\\n6 leads', 'Automotive motor\n6 leads')).toBeUndefined()
})

it('does not confuse Unicode offsets when restoring a quoted range', () => {
  expect(canonicalInvestigationQuote('🚗汽车电动机\\n引线 6 根。', '🚗汽车电动机\n引线 6 根。')).toBe('🚗汽车电动机\\n引线 6 根。')
})
